-- FR-NOTIF-02: e-mail delivery through Resend. Routing and quiet hours are decided when a
-- notification is created (20261218130000); this adds the queue the deliver-email function drains.
--
--   cron (every minute) → app.kick_email_delivery() → POST /functions/v1/deliver-email
--   deliver-email → claim_due_emails() → Resend → finish_email()
--
-- The function's address and its shared token live in Vault (project_url, email_delivery_token);
-- until both are set the job does nothing, so a project without e-mail configured is unaffected.
-- Mails carry no client names or phone numbers: only the kind, a property title and a link.

alter table public.notifications
  add column email_sent_at timestamptz,
  add column email_attempts smallint not null default 0 check (email_attempts between 0 and 10),
  -- Not before this time: a lease while a send is in flight, then the retry backoff
  add column email_next_at timestamptz,
  add column email_error text check (char_length(email_error) <= 500);

create index notifications_email_due_idx on public.notifications (send_at)
  where email_sent_at is null and 'email' = any (channels);

-- What is due now, by the recipient's current choices: e-mail still on, the kind not muted since,
-- not inside their quiet hours right now, an active member with an address. Five tries over
-- about an hour; mails older than two days are not worth sending any more.
create function app.due_emails() returns table (id uuid, send_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select n.id, n.send_at
  from public.notifications n
  join public.profiles pr on pr.org_id = n.org_id and pr.id = n.user_id and pr.is_active
  join auth.users u on u.id = n.user_id and u.email is not null
  where 'email' = any (n.channels)
    and 'email' = any (app.notification_channels(pr.notification_prefs, n.kind))
    and app.notification_send_at(pr.quiet_start, pr.quiet_end, now()) <= now()
    and n.email_sent_at is null
    and n.read_at is null
    and n.email_attempts < 5
    and n.send_at <= now()
    and n.created_at > now() - interval '2 days'
    and (n.email_next_at is null or n.email_next_at <= now())
$$;

create function public.claim_due_emails(p_limit integer default 20)
returns table (
  id uuid,
  kind text,
  to_email text,
  to_name text,
  office_name text,
  property_title text
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  with due as (
    select n.id
    from public.notifications n
    where n.id in (
      select d.id from app.due_emails() d
      order by d.send_at
      limit least(greatest(coalesce(p_limit, 20), 1), 50)
    )
    for update of n skip locked
  ),
  claimed as (
    update public.notifications n
    set email_attempts = n.email_attempts + 1,
        email_next_at = now() + make_interval(mins => 5 * (n.email_attempts + 1))
    from due
    where n.id = due.id
      -- Re-checked after the lock: another run may have claimed it meanwhile
      and n.email_sent_at is null
      and (n.email_next_at is null or n.email_next_at <= now())
    returning n.id, n.org_id, n.user_id, n.kind, n.payload
  )
  select c.id,
         c.kind,
         u.email::text,
         pr.name,
         o.name,
         p.title
  from claimed c
  join public.profiles pr on pr.org_id = c.org_id and pr.id = c.user_id
  join auth.users u on u.id = c.user_id
  join public.organizations o on o.id = c.org_id
  left join public.properties p
    on p.org_id = c.org_id
   and p.deleted_at is null
   and p.id = case when c.payload ->> 'property_id' ~ '^[0-9a-f-]{36}$'
                   then (c.payload ->> 'property_id')::uuid end;
end;
$$;

-- Mails the function claimed but did not reach before its time ran out go back unharmed
create function public.release_emails(p_ids uuid[]) returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications
  set email_attempts = greatest(email_attempts - 1, 0),
      email_next_at = null
  where id = any (p_ids) and email_sent_at is null;
$$;

create function public.finish_email(p_id uuid, p_error text default null) returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications
  set email_sent_at = case when p_error is null then now() end,
      email_next_at = case when p_error is null then null else email_next_at end,
      email_error = left(p_error, 500)
  where id = p_id and email_sent_at is null;
$$;

-- Only the delivery function (service role) claims and finishes mails
revoke execute on function public.claim_due_emails(integer), public.finish_email(uuid, text),
  public.release_emails(uuid[])
  from public, anon, authenticated;
grant execute on function public.claim_due_emails(integer), public.finish_email(uuid, text),
  public.release_emails(uuid[])
  to service_role;

-- Calls the function only when a mail is due, so an idle minute costs one indexed query
create function app.kick_email_delivery() returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  url text;
  token text;
begin
  select decrypted_secret into url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into token from vault.decrypted_secrets where name = 'email_delivery_token';
  if url is null or token is null then
    return false;
  end if;
  if not exists (select 1 from app.due_emails()) then
    return false;
  end if;
  perform net.http_post(
    url := rtrim(url, '/') || '/functions/v1/deliver-email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-delivery-token', token),
    body := '{}'::jsonb,
    -- Budget 20 s + one send, finish and release of 10 s each stays under this
    timeout_milliseconds := 60000
  );
  return true;
end;
$$;

select cron.schedule('email-delivery', '* * * * *', $$select app.kick_email_delivery()$$);

revoke execute on function app.kick_email_delivery(), app.due_emails() from authenticated, service_role;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
