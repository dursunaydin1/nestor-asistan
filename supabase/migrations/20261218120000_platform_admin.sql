-- FR-PLT: the platform admin's tools. They see every office with its usage, change an office's
-- plan or suspend and reactivate it, and answer support tickets. Everything goes through
-- security definer functions that check platform_admins first; the tables keep their RLS.

-- A ticket's answer is written by the platform admin and read by the sender
alter table public.support_tickets
  add column answer text check (char_length(answer) <= 5000),
  add column answered_at timestamptz;

-- Every office with its counters and its admins' names, newest first
create function public.platform_offices() returns table (
  id uuid,
  name text,
  plan_id text,
  status text,
  created_at timestamptz,
  user_count integer,
  property_count integer,
  request_count integer,
  admins text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admins only' using errcode = '42501';
  end if;
  return query
  select o.id, o.name, o.plan_id, o.status, o.created_at,
         coalesce(u.user_count, 0), coalesce(u.property_count, 0), coalesce(u.request_count, 0),
         (select string_agg(p.name, ', ' order by p.name) from public.profiles p
          where p.org_id = o.id and p.role = 'admin' and p.is_active)
  from public.organizations o
  left join public.org_usage u on u.org_id = o.id
  order by o.created_at desc;
end;
$$;

-- Plan and status are platform decisions (an office admin cannot change them). Closing an
-- office has its own flow (FR-ORG-05), so only active and suspended are set here.
create function public.platform_set_office(p_org_id uuid, p_plan_id text, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admins only' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended') then
    raise exception 'invalid status' using errcode = '22023';
  end if;
  if not exists (select 1 from public.plans where id = p_plan_id) then
    raise exception 'unknown plan' using errcode = '22023';
  end if;
  update public.organizations
  set plan_id = p_plan_id, status = p_status
  where id = p_org_id and status <> 'closing';
  if not found then
    raise exception 'office not found or closing' using errcode = 'P0002';
  end if;
end;
$$;

-- Tickets with the sender's office and name, open ones first
create function public.platform_tickets() returns table (
  id uuid,
  subject text,
  message text,
  status text,
  answer text,
  created_at timestamptz,
  office text,
  sender text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admins only' using errcode = '42501';
  end if;
  return query
  select t.id, t.subject, t.message, t.status, t.answer, t.created_at, o.name, p.name
  from public.support_tickets t
  join public.organizations o on o.id = t.org_id
  join public.profiles p on p.org_id = t.org_id and p.id = t.user_id
  order by (t.status = 'open') desc, t.created_at desc
  limit 200;
end;
$$;

create function public.platform_answer_ticket(p_ticket_id uuid, p_answer text, p_close boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admins only' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_answer, ''))) = 0 and not p_close then
    raise exception 'empty answer' using errcode = '22023';
  end if;
  update public.support_tickets
  set answer = coalesce(nullif(btrim(p_answer), ''), answer),
      answered_at = case when nullif(btrim(p_answer), '') is not null then now() else answered_at end,
      status = case when p_close then 'closed' else 'answered' end
  where id = p_ticket_id;
  if not found then
    raise exception 'ticket not found' using errcode = 'P0002';
  end if;
end;
$$;

grant execute on function
  public.platform_offices(), public.platform_set_office(uuid, text, text),
  public.platform_tickets(), public.platform_answer_ticket(uuid, text, boolean)
  to authenticated;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
revoke execute on function
  public.platform_offices(), public.platform_set_office(uuid, text, text),
  public.platform_tickets(), public.platform_answer_ticket(uuid, text, boolean)
  from public, anon;
