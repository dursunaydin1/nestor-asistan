-- M1 step 3: province / district / neighbourhood reference data, region columns on properties and
-- the regions a request asks for (data-model §8.2, matching.md §9). Rows come from the F0-8 source
-- through scripts/import-regions; codes are the source's own, so re-imports keep the same ids.
-- A record names a region at one level (province, district or neighbourhood); missing parents are
-- filled in from the lowest level and composite keys reject a path that does not hang together.

-- ---------------------------------------------------------------------------------------------
-- Reference tables (read-only for clients)
-- ---------------------------------------------------------------------------------------------

create table public.provinces (
  id integer primary key check (id > 0),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  -- normalizeTr(name); prefix search on the client and the server
  name_normalized text not null check (char_length(name_normalized) between 1 and 100)
);

create table public.districts (
  id integer primary key check (id > 0),
  province_id integer not null references public.provinces (id),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  name_normalized text not null check (char_length(name_normalized) between 1 and 100),
  unique (province_id, id)
);
create index districts_province_idx on public.districts (province_id);
create index districts_name_idx on public.districts (name_normalized text_pattern_ops);

create table public.neighborhoods (
  id integer primary key check (id > 0),
  district_id integer not null references public.districts (id),
  name text not null check (char_length(btrim(name)) between 1 and 150),
  name_normalized text not null check (char_length(name_normalized) between 1 and 150),
  unique (district_id, id)
);
create index neighborhoods_district_idx on public.neighborhoods (district_id);
create index neighborhoods_name_idx on public.neighborhoods (name_normalized text_pattern_ops);

-- ---------------------------------------------------------------------------------------------
-- Region columns on properties
-- ---------------------------------------------------------------------------------------------

alter table public.properties
  add column province_id integer references public.provinces (id),
  add column district_id integer,
  add column neighborhood_id integer,
  add foreign key (province_id, district_id) references public.districts (province_id, id),
  add foreign key (district_id, neighborhood_id) references public.neighborhoods (district_id, id),
  -- A composite key with a null column is not checked, so every level needs its parent
  add check (district_id is null or province_id is not null),
  add check (neighborhood_id is null or district_id is not null);
-- Query screen and matching filter by district inside the office
create index properties_org_district_idx on public.properties (org_id, district_id)
  where deleted_at is null;
create index properties_org_neighborhood_idx on public.properties (org_id, neighborhood_id)
  where deleted_at is null;

-- ---------------------------------------------------------------------------------------------
-- Regions a request asks for (several per request, each at one level)
-- ---------------------------------------------------------------------------------------------

create table public.request_regions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default app.current_org_id(),
  request_id uuid not null,
  owner_id uuid not null,
  province_id integer not null references public.provinces (id),
  district_id integer,
  neighborhood_id integer,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz,
  foreign key (org_id, request_id) references public.requests (org_id, id) on delete cascade,
  foreign key (province_id, district_id) references public.districts (province_id, id),
  foreign key (district_id, neighborhood_id) references public.neighborhoods (district_id, id),
  check (neighborhood_id is null or district_id is not null)
);
-- The same region once per request
create unique index request_regions_unique_idx
  on public.request_regions (request_id, province_id, district_id, neighborhood_id)
  nulls not distinct
  where deleted_at is null;
create index request_regions_request_idx on public.request_regions (org_id, request_id)
  where deleted_at is null;
create index request_regions_owner_idx on public.request_regions (org_id, owner_id);
create index request_regions_org_updated_idx on public.request_regions (org_id, updated_at, id);

-- ---------------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------------

-- The client may send only the lowest level it knows; parents it left empty are looked up.
-- Parents it did send are kept, so a mismatch fails on the composite foreign keys (23503)
-- instead of being silently "corrected".
create function app.fill_region_parents() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.neighborhood_id is not null and new.district_id is null then
    select n.district_id into new.district_id
    from public.neighborhoods n where n.id = new.neighborhood_id;
  end if;
  if new.district_id is not null and new.province_id is null then
    select d.province_id into new.province_id
    from public.districts d where d.id = new.district_id;
  end if;
  return new;
end;
$$;

-- Trigger names fire alphabetically: assign_code, fill_regions, guard_restore, set_search_text, touch
create trigger fill_regions before insert or update of province_id, district_id, neighborhood_id
  on public.properties
  for each row execute function app.fill_region_parents();

-- Region names join the searchable text, so "moda" finds the flats in Moda
create or replace function app.properties_search_text() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.search_text := app.search_text(
    new.code::text,
    new.title,
    new.address,
    (select n.name from public.neighborhoods n where n.id = new.neighborhood_id),
    (select d.name from public.districts d where d.id = new.district_id),
    (select p.name from public.provinces p where p.id = new.province_id)
  );
  return new;
end;
$$;

create trigger copy_owner before insert or update on public.request_regions
  for each row execute function app.copy_parent_owner('public.requests', 'request_id');
create trigger fill_regions before insert or update on public.request_regions
  for each row execute function app.fill_region_parents();
create trigger guard_restore before update of deleted_at on public.request_regions
  for each row execute function app.guard_restore();
create trigger touch before insert or update on public.request_regions
  for each row execute function app.touch_row();

-- ---------------------------------------------------------------------------------------------
-- Nightly cleanup: request regions in the trash go with the rest (step 10)
-- ---------------------------------------------------------------------------------------------

create or replace function app.nightly_cleanup(p_now timestamptz default now()) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cutoff timestamptz := p_now - interval '30 days';
  removed_properties integer;
  removed_requests integer;
  anonymised_persons integer;
  removed_requests_ids uuid[];
  anonymised_ids uuid[];
begin
  -- Files of media rows that are about to disappear, directly or with their property
  insert into app.storage_purge_queue (bucket, path)
  select 'media', m.storage_path
  from public.property_media m
  join public.properties p on p.id = m.property_id
  where m.deleted_at < cutoff or p.deleted_at < cutoff
  union all
  select 'public-media', m.public_copy_path
  from public.property_media m
  join public.properties p on p.id = m.property_id
  where (m.deleted_at < cutoff or p.deleted_at < cutoff) and m.public_copy_path is not null;

  delete from public.property_media where deleted_at < cutoff;
  delete from public.property_owners where deleted_at < cutoff;
  delete from public.properties where deleted_at < cutoff;
  get diagnostics removed_properties = row_count;
  delete from public.request_interests where deleted_at < cutoff;
  delete from public.request_regions where deleted_at < cutoff;
  delete from public.reminders where deleted_at < cutoff;
  delete from public.contact_log where deleted_at < cutoff;

  with gone as (
    delete from public.requests where deleted_at < cutoff returning id
  )
  select array_agg(id) into removed_requests_ids from gone;
  removed_requests := coalesce(cardinality(removed_requests_ids), 0);

  -- Persons: personal fields go, the row stays for statistics (FR-PER-06)
  with anonymised as (
    update public.persons
    set name = '—',
        phone1_e164 = null,
        phone2_e164 = null,
        email = null,
        source = null,
        notes = null,
        anonymized_at = p_now
    where deleted_at < cutoff and anonymized_at is null
    returning id
  )
  select array_agg(id) into anonymised_ids from anonymised;
  anonymised_persons := coalesce(cardinality(anonymised_ids), 0);

  if anonymised_persons > 0 then
    delete from public.contact_log where person_id = any (anonymised_ids);
    update public.requests set notes = null where person_id = any (anonymised_ids);
  end if;

  -- The change log must not keep what was just erased
  update public.audit_log
  set before = null, after = null
  where (table_name = 'persons' and row_id = any (coalesce(anonymised_ids, '{}')))
     or (table_name = 'requests' and row_id = any (coalesce(removed_requests_ids, '{}')))
     or (
       table_name = 'requests'
       and row_id in (select r.id from public.requests r where r.person_id = any (coalesce(anonymised_ids, '{}')))
     );

  -- Outbox retries never come back after 30 days (ADR-0001)
  delete from app.applied_ops where applied_at < cutoff;

  return jsonb_build_object(
    'properties', removed_properties,
    'requests', removed_requests,
    'persons_anonymised', anonymised_persons
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Privileges and policies
-- ---------------------------------------------------------------------------------------------

revoke all on public.provinces, public.districts, public.neighborhoods, public.request_regions
  from anon, authenticated;

alter table public.provinces enable row level security;
alter table public.districts enable row level security;
alter table public.neighborhoods enable row level security;
alter table public.request_regions enable row level security;

-- Regions: reference data, read by every signed-in user; written only by migrations and seeds
grant select on public.provinces, public.districts, public.neighborhoods to authenticated;
create policy provinces_select on public.provinces
  for select to authenticated using (true);
create policy districts_select on public.districts
  for select to authenticated using (true);
create policy neighborhoods_select on public.neighborhoods
  for select to authenticated using (true);

-- properties: the new columns follow the existing agent + admin write rules
grant insert (province_id, district_id, neighborhood_id) on public.properties to authenticated;
grant update (province_id, district_id, neighborhood_id) on public.properties to authenticated;

-- request_regions: same visibility as the request (rule 3); owner_id comes from the request
grant select on public.request_regions to authenticated;
grant insert (id, org_id, request_id, province_id, district_id, neighborhood_id)
  on public.request_regions to authenticated;
grant update (deleted_at) on public.request_regions to authenticated;

create policy request_regions_select on public.request_regions
  for select to authenticated
  using (
    org_id = (select app.current_org_id())
    and (owner_id = (select auth.uid()) or (select app.is_admin()))
  );
create policy request_regions_insert on public.request_regions
  for insert to authenticated
  with check (
    org_id = (select app.current_org_id())
    and (select app.org_is_writable())
    and (owner_id = (select auth.uid()) or (select app.is_admin()))
  );
create policy request_regions_update on public.request_regions
  for update to authenticated
  using (
    org_id = (select app.current_org_id())
    and (select app.org_is_writable())
    and (owner_id = (select auth.uid()) or (select app.is_admin()))
  )
  with check (
    org_id = (select app.current_org_id())
    and (owner_id = (select auth.uid()) or (select app.is_admin()))
  );

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
-- Restated after the replace above: only the cron job (postgres) may run the cleanup
revoke execute on function app.nightly_cleanup(timestamptz) from authenticated, service_role;
