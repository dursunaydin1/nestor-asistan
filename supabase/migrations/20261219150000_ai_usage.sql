-- AI drafts and summaries (ai-assist edge function). Each user has a monthly allowance from the
-- office's plan (plans.limits.ai_requests_per_user_month; a missing limit means no cap). The
-- function takes one unit before it asks the model and gives it back when no text came out.
-- Months are counted in Turkey time, where the offices are.

create table public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  org_id uuid not null references public.organizations (id) on delete cascade,
  used integer not null default 0 check (used >= 0),
  primary key (user_id, month)
);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;

create policy ai_usage_select_own on public.ai_usage
  for select to authenticated
  using (user_id = (select auth.uid()));

create function app.ai_month() returns date
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', now() at time zone 'Europe/Istanbul')::date
$$;

create function app.ai_limit() returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (pl.limits ->> 'ai_requests_per_user_month')::integer
  from public.profiles p
  join public.organizations o on o.id = p.org_id
  join public.plans pl on pl.id = o.plan_id
  where p.id = auth.uid() and p.is_active
$$;

-- Takes one unit for the signed-in user. Returns what is left this month (null: no cap).
-- Raises ai_not_allowed (inactive user or office not writable) or ai_limit_reached.
create function public.use_ai_request() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  org uuid := app.current_org_id();
  cap integer := app.ai_limit();
  this_month date := app.ai_month();
  now_used integer;
begin
  if uid is null or org is null or not app.org_is_writable() then
    raise exception 'ai_not_allowed' using errcode = '42501';
  end if;

  insert into public.ai_usage as u (user_id, month, org_id, used)
  values (uid, this_month, org, 1)
  on conflict (user_id, month) do update
    set used = u.used + 1
    where cap is null or u.used < cap
  returning used into now_used;

  -- No row: the month's units are used up. Over the cap: only a cap of 0 gets here, through the
  -- first insert; the exception undoes it.
  if now_used is null or (cap is not null and now_used > cap) then
    raise exception 'ai_limit_reached' using errcode = 'P0001';
  end if;

  return case when cap is null then null else cap - now_used end;
end;
$$;

-- Gives back one unit of this month (the model failed or declined)
create function public.refund_ai_request() returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_usage
  set used = used - 1
  where user_id = auth.uid() and month = app.ai_month() and used > 0
$$;

-- What the signed-in user has used this month, and the cap (null: no cap)
create function public.my_ai_usage(out used integer, out cap integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select u.used from public.ai_usage u
              where u.user_id = auth.uid() and u.month = app.ai_month()), 0),
    app.ai_limit()
$$;

revoke execute on function
  public.use_ai_request(), public.refund_ai_request(), public.my_ai_usage()
  from public, anon;
grant execute on function
  public.use_ai_request(), public.refund_ai_request(), public.my_ai_usage()
  to authenticated;

revoke execute on all functions in schema app from public, anon;
