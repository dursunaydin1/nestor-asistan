-- Fixes from the review of M1–M5 (PR #1).
-- 1. Office lock: invitations and member changes are serialized per office, so two admins cannot
--    both take the last seat or demote each other until no admin is left.
-- 2. Anonymised persons (FR-PER-06) are frozen: no edits and no new child records from clients.
-- 3. Matching tolerates a malformed requests.preferences.required_features, and new writes must
--    store an array there.

-- ---------------------------------------------------------------------------------------------
-- 1. Office lock
-- ---------------------------------------------------------------------------------------------

create function app.lock_office(p_org_id uuid) returns void
language sql
set search_path = ''
as $$ select pg_advisory_xact_lock(hashtextextended('office:' || p_org_id::text, 0)) $$;

create or replace function public.create_invitation(p_email text, p_role text default 'staff') returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid := app.current_org_id();
  address text := lower(btrim(p_email));
  max_users integer;
  token text := encode(extensions.gen_random_bytes(24), 'hex');
  invite_id uuid;
begin
  if org is null or not app.is_admin() then
    raise exception 'only an admin can invite' using errcode = '42501';
  end if;
  if not app.org_is_writable() then
    raise exception 'office is read-only' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.profiles p join auth.users u on u.id = p.id
    where p.org_id = org and lower(u.email) = address
  ) then
    raise exception 'already a member' using errcode = '23505';
  end if;

  -- Seats are counted under the office lock, so two invitations cannot both take the last one
  perform app.lock_office(org);

  -- A new invitation replaces an open one to the same address
  update public.invitations set revoked_at = now()
  where org_id = org and email = address and used_at is null and revoked_at is null;

  max_users := app.plan_limit(org, 'max_users');
  if max_users is not null and app.seats_used(org) >= max_users then
    raise exception 'plan_limit:max_users' using errcode = 'P0001';
  end if;

  insert into public.invitations (org_id, email, role, invited_by)
  values (org, address, p_role, auth.uid())
  returning id into invite_id;
  insert into public.invitation_tokens (invitation_id, org_id, token_hash)
  values (invite_id, org, app.sha256_hex(token));

  return jsonb_build_object('invitation_id', invite_id, 'token', token);
end;
$$;

create or replace function public.set_member(p_user_id uuid, p_role text, p_is_active boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid := app.current_org_id();
  target public.profiles;
  max_users integer;
begin
  if org is null or not app.is_admin() or not app.org_is_writable() then
    raise exception 'only an admin can change members' using errcode = '42501';
  end if;
  -- One member change at a time per office: the last-admin check and the seat count both read
  -- other members, which a concurrent change could alter before this one commits
  perform app.lock_office(org);
  select * into target from public.profiles where id = p_user_id and org_id = org for update;
  if target.id is null then
    raise exception 'member not found' using errcode = 'P0002';
  end if;
  if p_role not in ('admin', 'staff') then
    raise exception 'invalid role' using errcode = '22023';
  end if;

  if target.role = 'admin' and target.is_active and (p_role <> 'admin' or not p_is_active)
    and not exists (
      select 1 from public.profiles p
      where p.org_id = org and p.role = 'admin' and p.is_active and p.id <> p_user_id
    ) then
    raise exception 'last_admin' using errcode = 'P0001';
  end if;

  if p_is_active and not target.is_active then
    max_users := app.plan_limit(org, 'max_users');
    if max_users is not null and app.seats_used(org) >= max_users then
      raise exception 'plan_limit:max_users' using errcode = 'P0001';
    end if;
  end if;

  update public.profiles set role = p_role, is_active = p_is_active where id = p_user_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Anonymised persons
-- ---------------------------------------------------------------------------------------------

-- Server jobs (no signed-in user) may still touch the row, e.g. the final purge
create function app.guard_anonymized_person() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.anonymized_at is not null and auth.uid() is not null then
    raise exception 'person is anonymised' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_anonymized before update on public.persons
  for each row execute function app.guard_anonymized_person();

-- Child records (notes, reminders, requests, interests, ownership) of an anonymised person
create function app.guard_anonymized_parent() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.person_id is not null and auth.uid() is not null and exists (
    select 1 from public.persons p where p.id = new.person_id and p.anonymized_at is not null
  ) then
    raise exception 'person is anonymised' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_anonymized before insert on public.contact_log
  for each row execute function app.guard_anonymized_parent();
create trigger guard_anonymized before insert on public.reminders
  for each row execute function app.guard_anonymized_parent();
create trigger guard_anonymized before insert on public.requests
  for each row execute function app.guard_anonymized_parent();
create trigger guard_anonymized before insert on public.request_interests
  for each row execute function app.guard_anonymized_parent();
create trigger guard_anonymized before insert on public.property_owners
  for each row execute function app.guard_anonymized_parent();

-- ---------------------------------------------------------------------------------------------
-- 3. required_features
-- ---------------------------------------------------------------------------------------------

-- Drop malformed legacy values first, so later updates of old rows (e.g. the nightly cleanup)
-- never trip the check; valid arrays stay as they are
update public.requests
   set preferences = preferences - 'required_features'
 where preferences ? 'required_features'
   and jsonb_typeof(preferences -> 'required_features') <> 'array';

alter table public.requests add constraint requests_required_features_array check (
  not (preferences ? 'required_features')
  or jsonb_typeof(preferences -> 'required_features') = 'array'
);

create or replace function app.match_pairs(
  p_org_id uuid,
  p_property_id uuid default null,
  p_request_id uuid default null
) returns table (
  request_id uuid,
  property_id uuid,
  score smallint,
  tags text[],
  score_detail jsonb
)
language sql
stable
set search_path = ''
as $$
  with pairs as (
    select
      r.id as request_id,
      p.id as property_id,
      app.match_price(p, r.transactions) as price,
      coalesce(p.area_net, p.area_gross) as area,
      r.budget_min, r.budget_max, r.area_min, r.area_max,
      r.rooms as wanted_rooms, p.rooms,
      exists (
        select 1 from public.request_regions rr
        where rr.request_id = r.id and rr.deleted_at is null
      ) as has_regions,
      -- Only a JSON array counts; anything else (written past the client) is no preference
      case when jsonb_typeof(r.preferences -> 'required_features') = 'array'
           then r.preferences -> 'required_features' else '[]'::jsonb end as features,
      p.details
    from public.requests r
    join public.properties p
      on p.org_id = r.org_id
     and p.kind = r.kind
     and p.transactions && r.transactions
    where r.org_id = p_org_id
      and (p_property_id is null or p.id = p_property_id)
      and (p_request_id is null or r.id = p_request_id)
      and r.status = 'active' and r.deleted_at is null
      and p.status = 'active' and p.deleted_at is null
      -- Region: inside one of the requested areas, at the level the client gave
      and (
        not exists (
          select 1 from public.request_regions rr
          where rr.request_id = r.id and rr.deleted_at is null
        )
        or exists (
          select 1 from public.request_regions rr
          where rr.request_id = r.id and rr.deleted_at is null
            and rr.province_id = p.province_id
            and (rr.district_id is null or rr.district_id = p.district_id)
            and (rr.neighborhood_id is null or rr.neighborhood_id = p.neighborhood_id)
        )
      )
  ),
  parts as (
    select
      pairs.*,
      -- Hard: more than 10 % over budget never qualifies
      (budget_max is null or price is null or price <= budget_max * 1.10) as within_budget,
      case
        when budget_min is null and budget_max is null then 25
        when price is null then 15
        when (budget_min is null or price >= budget_min)
         and (budget_max is null or price <= budget_max) then 25
        when budget_max is not null and price > budget_max then 10
        else 15
      end as budget_points,
      case
        when area_min is null and area_max is null then 15
        when area is null then 7
        when (area_min is null or area >= area_min) and (area_max is null or area <= area_max)
          then 15
        when (area_min is null or area >= area_min * 0.9)
         and (area_max is null or area <= area_max * 1.1) then 7
        else 0
      end as area_points,
      case
        when wanted_rooms is null or cardinality(wanted_rooms) = 0 then 10
        when rooms is null then 5
        when rooms = any (wanted_rooms) then 10
        else 0
      end as room_points,
      (
        select count(*) filter (where app.has_feature(details, f))::numeric
               / nullif(count(*), 0)
        from jsonb_array_elements_text(features) as f
      ) as feature_share
    from pairs
  ),
  scored as (
    select
      parts.*,
      round(10 * coalesce(feature_share, 1))::int as feature_points
    from parts
    where within_budget
  )
  select
    request_id,
    property_id,
    (30 + budget_points + area_points + room_points + 10 + feature_points)::smallint as score,
    array['kind', 'transaction']
      || case when (budget_min is not null or budget_max is not null) and budget_points = 25
              then array['budget'] else '{}' end
      || case when (area_min is not null or area_max is not null) and area_points = 15
              then array['area'] else '{}' end
      || case when cardinality(wanted_rooms) > 0 and room_points = 10
              then array['rooms'] else '{}' end
      || case when has_regions then array['region'] else '{}' end
      || case when feature_share = 1 then array['features'] else '{}' end
      as tags,
    jsonb_build_object(
      'base', 30, 'budget', budget_points, 'area', area_points, 'rooms', room_points,
      'region', 10, 'features', feature_points
    ) as score_detail
  from scored
  where 30 + budget_points + area_points + room_points + 10 + feature_points
        >= app.match_threshold()
$$;

revoke execute on function app.lock_office(uuid), app.match_pairs(uuid, uuid, uuid)
  from authenticated, service_role;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
