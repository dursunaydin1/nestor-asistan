-- Regions, region columns on properties and request regions (M1 step 3, rule 3).
-- Office A: admin a1, staff a2 and a3. Office B: admin b1. All data is synthetic and rolled back.
-- CI only (ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000000', 'a1@example.test'),
  ('a2000000-0000-0000-0000-000000000000', 'a2@example.test'),
  ('a3000000-0000-0000-0000-000000000000', 'a3@example.test'),
  ('b1000000-0000-0000-0000-000000000000', 'b1@example.test');

insert into public.organizations (id, name) values
  ('0a000000-0000-0000-0000-000000000000', 'Office A'),
  ('0b000000-0000-0000-0000-000000000000', 'Office B');

insert into public.profiles (id, org_id, name, role) values
  ('a1000000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'Admin A', 'admin'),
  ('a2000000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'Staff A', 'staff'),
  ('a3000000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'Staff A2', 'staff'),
  ('b1000000-0000-0000-0000-000000000000', '0b000000-0000-0000-0000-000000000000', 'Admin B', 'admin');

-- Codes above the real ranges so a seeded database cannot collide
insert into public.provinces (id, name, name_normalized) values
  (9034, 'İSTANBUL', 'istanbul'),
  (9076, 'IĞDIR', 'ığdır');
insert into public.districts (id, province_id, name, name_normalized) values
  (91001, 9034, 'KADIKÖY', 'kadıköy'),
  (91002, 9034, 'ÜSKÜDAR', 'üsküdar'),
  (97601, 9076, 'MERKEZ', 'merkez');
insert into public.neighborhoods (id, district_id, name, name_normalized) values
  (9100101, 91001, 'Caferağa', 'caferağa'),
  (9100102, 91001, 'Moda', 'moda'),
  (9100201, 91002, 'Kuzguncuk', 'kuzguncuk');

insert into public.persons (id, org_id, owner_id, name) values
  ('9a200000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'Ayşe Yılmaz'),
  ('9a300000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000', 'Can Kaya'),
  ('9b100000-0000-0000-0000-000000000000', '0b000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000', 'Deniz Ak');

insert into public.requests (id, org_id, person_id, kind, transactions) values
  ('5a200000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', '9a200000-0000-0000-0000-000000000000', 'residential', '{sale}'),
  ('5a300000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', '9a300000-0000-0000-0000-000000000000', 'residential', '{sale}'),
  ('5b100000-0000-0000-0000-000000000000', '0b000000-0000-0000-0000-000000000000', '9b100000-0000-0000-0000-000000000000', 'residential', '{rent}');

insert into public.request_regions (id, org_id, request_id, province_id, district_id) values
  ('6a300000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', '5a300000-0000-0000-0000-000000000000', 9034, 91002),
  ('6b100000-0000-0000-0000-000000000000', '0b000000-0000-0000-0000-000000000000', '5b100000-0000-0000-0000-000000000000', 9076, null);

-- ---------------------------------------------------------------- anon
set local role anon;
select throws_ok(
  $$ select count(*) from public.provinces $$,
  '42501', null,
  'anon cannot read provinces'
);
select throws_ok(
  $$ select count(*) from public.request_regions $$,
  '42501', null,
  'anon cannot read request regions'
);
reset role;

-- ---------------------------------------------------------------- staff a2
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000000","role":"authenticated"}', true);

select is(
  (select count(*)::int from public.neighborhoods where district_id = 91001),
  2,
  'any signed-in user reads the region tables'
);
select results_eq(
  $$ select name from public.neighborhoods where name_normalized like 'mo%' and district_id = 91001 $$,
  $$ values ('Moda'::text) $$,
  'neighbourhoods are found by normalised prefix'
);
select throws_ok(
  $$ insert into public.provinces (id, name, name_normalized) values (9099, 'X', 'x') $$,
  '42501', null,
  'clients cannot write region data'
);
select throws_ok(
  $$ update public.districts set name = 'X' where id = 91001 $$,
  '42501', null,
  'clients cannot edit region data'
);

-- Properties: the lowest level is enough
insert into public.properties (id, kind, transactions, price_sale, title, neighborhood_id)
values ('7a200000-0000-0000-0000-000000000000', 'residential', '{sale}', 1000000, '3+1 deniz manzaralı', 9100102);
select row_eq(
  $$ select province_id, district_id, neighborhood_id from public.properties
     where id = '7a200000-0000-0000-0000-000000000000' $$,
  row(9034, 91001, 9100102),
  'a property with only a neighbourhood gets its district and province'
);
select ok(
  (select search_text like '%moda%' and search_text like '%kadıköy%' and search_text like '%istanbul%'
   from public.properties where id = '7a200000-0000-0000-0000-000000000000'),
  'region names are searchable, Turkish-lowercased'
);

insert into public.properties (id, kind, transactions, price_sale, district_id)
values ('7a210000-0000-0000-0000-000000000000', 'land', '{sale}', 500000, 91002);
select row_eq(
  $$ select province_id, district_id, neighborhood_id from public.properties
     where id = '7a210000-0000-0000-0000-000000000000' $$,
  row(9034, 91002, null::integer),
  'a property can stop at district level'
);

select throws_ok(
  $$ insert into public.properties (kind, transactions, price_sale, district_id, neighborhood_id)
     values ('residential', '{sale}', 1, 91002, 9100102) $$,
  '23503', null,
  'a neighbourhood outside the given district is rejected'
);
select throws_ok(
  $$ insert into public.properties (kind, transactions, price_sale, province_id, district_id)
     values ('residential', '{sale}', 1, 9076, 91001) $$,
  '23503', null,
  'a district outside the given province is rejected'
);
select throws_ok(
  $$ insert into public.properties (kind, transactions, price_sale, neighborhood_id)
     values ('residential', '{sale}', 1, 9999999) $$,
  '23514', null,
  'an unknown neighbourhood is rejected'
);

update public.properties set neighborhood_id = 9100101
where id = '7a200000-0000-0000-0000-000000000000';
select is(
  (select neighborhood_id from public.properties where id = '7a200000-0000-0000-0000-000000000000'),
  9100101,
  'the agent moves the property to another neighbourhood of the same district'
);
select throws_ok(
  $$ update public.properties set neighborhood_id = 9100201
     where id = '7a200000-0000-0000-0000-000000000000' $$,
  '23503', null,
  'moving to a neighbourhood of another district needs the district too'
);
update public.properties set district_id = 91002, neighborhood_id = 9100201
where id = '7a200000-0000-0000-0000-000000000000';
select ok(
  (select search_text like '%kuzguncuk%' and search_text like '%üsküdar%' and search_text not like '%moda%'
   from public.properties where id = '7a200000-0000-0000-0000-000000000000'),
  'search text follows the region change'
);

-- Request regions: owner from the request, parents filled in
insert into public.request_regions (id, request_id, neighborhood_id)
values ('6a200000-0000-0000-0000-000000000000', '5a200000-0000-0000-0000-000000000000', 9100102);
select row_eq(
  $$ select owner_id, province_id, district_id from public.request_regions
     where id = '6a200000-0000-0000-0000-000000000000' $$,
  row('a2000000-0000-0000-0000-000000000000'::uuid, 9034, 91001),
  'a request region takes its owner from the request and fills its parents'
);
insert into public.request_regions (request_id, province_id)
values ('5a200000-0000-0000-0000-000000000000', 9034);
select is(
  (select count(*)::int from public.request_regions where request_id = '5a200000-0000-0000-0000-000000000000'),
  2,
  'a request can ask for a whole province next to a neighbourhood'
);
select throws_ok(
  $$ insert into public.request_regions (request_id, province_id)
     values ('5a200000-0000-0000-0000-000000000000', 9034) $$,
  '23505', null,
  'the same region is listed once per request'
);
select results_eq(
  $$ select id from public.request_regions where district_id = 91002 $$,
  $$ select id from public.request_regions where false $$,
  'staff never sees a colleague''s request regions (rule 3)'
);
select throws_ok(
  $$ insert into public.request_regions (request_id, province_id)
     values ('5a300000-0000-0000-0000-000000000000', 9034) $$,
  '42501', null,
  'staff cannot attach a region to a colleague''s request'
);
select throws_ok(
  $$ update public.request_regions set province_id = 9076
     where id = '6a200000-0000-0000-0000-000000000000' $$,
  '42501', null,
  'a request region is replaced, not edited'
);

update public.request_regions set deleted_at = now()
where id = '6a200000-0000-0000-0000-000000000000';
select isnt(
  (select deleted_at from public.request_regions where id = '6a200000-0000-0000-0000-000000000000'),
  null,
  'the owner removes a request region (soft delete)'
);
select throws_ok(
  $$ update public.request_regions set deleted_at = null
     where id = '6a200000-0000-0000-0000-000000000000' $$,
  '42501', null,
  'only an admin restores a request region'
);
insert into public.request_regions (id, request_id, neighborhood_id)
values ('6a210000-0000-0000-0000-000000000000', '5a200000-0000-0000-0000-000000000000', 9100102);
select pass('a removed region can be added again');

-- ---------------------------------------------------------------- admin a1
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select is(
  (select count(*)::int from public.request_regions),
  4,
  'the admin sees every request region of the office, not other offices'
);
select throws_ok(
  $$ update public.request_regions set deleted_at = null
     where id = '6a200000-0000-0000-0000-000000000000' $$,
  '23505', null,
  'a restore that would list a region twice is rejected'
);
update public.request_regions set deleted_at = now()
where id = '6a210000-0000-0000-0000-000000000000';
update public.request_regions set deleted_at = null
where id = '6a200000-0000-0000-0000-000000000000';
select is(
  (select deleted_at from public.request_regions where id = '6a200000-0000-0000-0000-000000000000'),
  null,
  'the admin restores a request region'
);

-- ---------------------------------------------------------------- admin b1
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select results_eq(
  $$ select id from public.request_regions $$,
  $$ values ('6b100000-0000-0000-0000-000000000000'::uuid) $$,
  'another office sees only its own request regions'
);
select throws_ok(
  $$ insert into public.request_regions (request_id, province_id)
     values ('5a200000-0000-0000-0000-000000000000', 9034) $$,
  -- The request is hidden, so no owner is copied; the admin passes RLS and the null owner fails
  '23502', null,
  'another office cannot attach regions to this office''s requests'
);

-- ---------------------------------------------------------------- nightly cleanup
reset role;
select app.nightly_cleanup(now() + interval '31 days');
select is(
  (select count(*)::int from public.request_regions where id = '6a210000-0000-0000-0000-000000000000'),
  0,
  'the nightly cleanup deletes request regions 30 days after they were removed'
);
select is(
  (select count(*)::int from public.request_regions),
  4,
  'live request regions survive the cleanup'
);

select * from finish();
rollback;
