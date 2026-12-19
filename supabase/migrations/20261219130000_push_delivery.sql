-- FR-NOTIF-02: Web Push delivery, the same way as e-mail (20261219110000):
--
--   cron (every minute) → app.kick_push_delivery() → POST /functions/v1/deliver-push
--   deliver-push → claim_due_pushes() → each of the user's devices → finish_push()
--
-- The shared token both delivery functions accept is now Vault "delivery_token" (function secret
-- DELIVERY_TOKEN); nothing was deployed with the e-mail-only name, so it is simply renamed.
-- A push carries the same text as the e-mail: no client names, no phone numbers.

alter table public.notifications
  add column push_sent_at timestamptz,
  add column push_attempts smallint not null default 0 check (push_attempts between 0 and 10),
  add column push_next_at timestamptz,
  add column push_error text check (char_length(push_error) <= 500);

create index notifications_push_due_idx on public.notifications (send_at)
  where push_sent_at is null and 'push' = any (channels);

-- Due now by the recipient's current choices, on a user who has at least one device
create function app.due_pushes() returns table (id uuid, send_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select n.id, n.send_at
  from public.notifications n
  join public.profiles pr on pr.org_id = n.org_id and pr.id = n.user_id and pr.is_active
  where 'push' = any (n.channels)
    and 'push' = any (app.notification_channels(pr.notification_prefs, n.kind))
    and app.notification_send_at(pr.quiet_start, pr.quiet_end, now()) <= now()
    and exists (select 1 from public.push_subscriptions s
                where s.user_id = n.user_id and s.org_id = n.org_id)
    and n.push_sent_at is null
    and n.read_at is null
    and n.push_attempts < 5
    and n.send_at <= now()
    -- A push is about now; after a day it is noise
    and n.created_at > now() - interval '1 day'
    and (n.push_next_at is null or n.push_next_at <= now())
$$;

create function public.claim_due_pushes(p_limit integer default 20)
returns table (
  id uuid,
  kind text,
  office_name text,
  property_title text,
  devices jsonb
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
      select d.id from app.due_pushes() d
      order by d.send_at
      limit least(greatest(coalesce(p_limit, 20), 1), 50)
    )
    for update of n skip locked
  ),
  claimed as (
    update public.notifications n
    set push_attempts = n.push_attempts + 1,
        push_next_at = now() + make_interval(mins => 2 * (n.push_attempts + 1))
    from due
    where n.id = due.id
      and n.push_sent_at is null
      and (n.push_next_at is null or n.push_next_at <= now())
    returning n.id, n.org_id, n.user_id, n.kind, n.payload
  )
  select c.id,
         c.kind,
         o.name,
         p.title,
         coalesce(
           (select jsonb_agg(jsonb_build_object(
                     'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth_secret))
            from public.push_subscriptions s
            where s.user_id = c.user_id and s.org_id = c.org_id),
           '[]'::jsonb)
  from claimed c
  join public.organizations o on o.id = c.org_id
  left join public.properties p
    on p.org_id = c.org_id
   and p.deleted_at is null
   and p.id = case when c.payload ->> 'property_id' ~ '^[0-9a-f-]{36}$'
                   then (c.payload ->> 'property_id')::uuid end;
end;
$$;

create function public.release_pushes(p_ids uuid[]) returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications
  set push_attempts = greatest(push_attempts - 1, 0),
      push_next_at = null
  where id = any (p_ids) and push_sent_at is null;
$$;

-- p_gone: endpoints the push service reported as expired (404/410); they are removed for good.
-- p_used: endpoints that took it. Sent when at least one did; otherwise the error stays for the
-- retry.
create function public.finish_push(
  p_id uuid,
  p_error text default null,
  p_gone text[] default '{}',
  p_used text[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
  org uuid;
begin
  select n.user_id, n.org_id into owner, org from public.notifications n where n.id = p_id;
  if owner is null then
    return;
  end if;
  delete from public.push_subscriptions s
  where s.user_id = owner and s.org_id = org and s.endpoint = any (coalesce(p_gone, '{}'));
  update public.push_subscriptions s
  set last_used_at = now()
  where s.user_id = owner and s.org_id = org and s.endpoint = any (coalesce(p_used, '{}'));
  update public.notifications
  set push_sent_at = case when p_error is null then now() end,
      push_next_at = case when p_error is null then null else push_next_at end,
      push_error = left(p_error, 500)
  where id = p_id and push_sent_at is null;
end;
$$;

revoke execute on function public.claim_due_pushes(integer), public.release_pushes(uuid[]),
  public.finish_push(uuid, text, text[], text[])
  from public, anon, authenticated;
grant execute on function public.claim_due_pushes(integer), public.release_pushes(uuid[]),
  public.finish_push(uuid, text, text[], text[])
  to service_role;

-- One helper for both delivery functions: posts only when that queue has work
create function app.kick_delivery(p_function text) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  url text;
  token text;
begin
  select decrypted_secret into url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into token from vault.decrypted_secrets where name = 'delivery_token';
  if url is null or token is null then
    return false;
  end if;
  if p_function = 'deliver-email' then
    if not exists (select 1 from app.due_emails()) then
      return false;
    end if;
  elsif p_function = 'deliver-push' then
    if not exists (select 1 from app.due_pushes()) then
      return false;
    end if;
  else
    raise exception 'unknown delivery function %', p_function using errcode = '22023';
  end if;
  perform net.http_post(
    url := rtrim(url, '/') || '/functions/v1/' || p_function,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-delivery-token', token),
    body := '{}'::jsonb,
    -- Budget 20 s + one send, finish and release of 10 s each stays under this
    timeout_milliseconds := 60000
  );
  return true;
end;
$$;

select cron.unschedule('email-delivery');
drop function app.kick_email_delivery();
select cron.schedule('email-delivery', '* * * * *', $$select app.kick_delivery('deliver-email')$$);
select cron.schedule('push-delivery', '* * * * *', $$select app.kick_delivery('deliver-push')$$);

revoke execute on function app.kick_delivery(text), app.due_pushes() from authenticated, service_role;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
