-- Matching reads building age, floor range, zoning and "no shared deed" (FR-MATCH-02): they share
-- the 10 feature points, a listing that does not say scores half, malformed values are ignored.
-- All data is synthetic and rolled back. CI only (ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-000000000000', 'c1@example.test');
insert into public.organizations (id, name) values
  ('0c000000-0000-0000-0000-000000000000', 'Office C');
insert into public.profiles (id, org_id, name, role) values
  ('c1000000-0000-0000-0000-000000000000', '0c000000-0000-0000-0000-000000000000', 'Admin C', 'admin');

-- Codes above the real ranges so a seeded database cannot collide
insert into public.provinces (id, name, name_normalized) values (9035, 'İZMİR', 'izmir');
insert into public.districts (id, province_id, name, name_normalized) values
  (92001, 9035, 'KARŞIYAKA', 'karşıyaka');
insert into public.neighborhoods (id, district_id, name, name_normalized) values
  (9200101, 92001, 'Bostanlı', 'bostanlı');

insert into public.persons (id, org_id, owner_id, name) values
  ('9c100000-0000-0000-0000-000000000000', '0c000000-0000-0000-0000-000000000000',
   'c1000000-0000-0000-0000-000000000000', 'Ece Kaya');

insert into public.requests (id, org_id, person_id, kind, transactions, preferences) values
  -- At most 10 years old, floors 1–5
  ('5c100000-0000-0000-0000-000000000000', '0c000000-0000-0000-0000-000000000000',
   '9c100000-0000-0000-0000-000000000000', 'residential', '{sale}',
   '{"max_building_age": 10, "floor_min": 1, "floor_max": 5}'),
  -- A malformed age written past the client: no preference
  ('5c200000-0000-0000-0000-000000000000', '0c000000-0000-0000-0000-000000000000',
   '9c100000-0000-0000-0000-000000000000', 'residential', '{sale}',
   '{"max_building_age": "new"}'),
  -- Land zoned for housing, no shared deed
  ('5c300000-0000-0000-0000-000000000000', '0c000000-0000-0000-0000-000000000000',
   '9c100000-0000-0000-0000-000000000000', 'land', '{sale}',
   '{"zoning": ["residential"], "shared_deed_ok": false}');

insert into public.properties
  (id, org_id, agent_id, kind, transactions, price_sale, floor, neighborhood_id, details) values
  -- Fits both wishes
  ('7c100000-0000-0000-0000-000000000000', '0c000000-0000-0000-0000-000000000000',
   'c1000000-0000-0000-0000-000000000000', 'residential', '{sale}', 3000000, 3, 9200101,
   '{"building_age": 5}'),
  -- Too old, right floor
  ('7c200000-0000-0000-0000-000000000000', '0c000000-0000-0000-0000-000000000000',
   'c1000000-0000-0000-0000-000000000000', 'residential', '{sale}', 3000000, 3, 9200101,
   '{"building_age": 30}'),
  -- Says nothing about either
  ('7c300000-0000-0000-0000-000000000000', '0c000000-0000-0000-0000-000000000000',
   'c1000000-0000-0000-0000-000000000000', 'residential', '{sale}', 3000000, null, 9200101,
   '{}'),
  -- Land that fits
  ('7c400000-0000-0000-0000-000000000000', '0c000000-0000-0000-0000-000000000000',
   'c1000000-0000-0000-0000-000000000000', 'land', '{sale}', 1000000, null, 9200101,
   '{"zoning": "residential", "shared_deed": false}'),
  -- Industrial land on a shared deed
  ('7c500000-0000-0000-0000-000000000000', '0c000000-0000-0000-0000-000000000000',
   'c1000000-0000-0000-0000-000000000000', 'land', '{sale}', 1000000, null, 9200101,
   '{"zoning": "industrial", "shared_deed": true}');

create temp table result as
select * from app.match_pairs('0c000000-0000-0000-0000-000000000000');

select is(
  (select score from result where request_id = '5c100000-0000-0000-0000-000000000000'
     and property_id = '7c100000-0000-0000-0000-000000000000')::int,
  100, 'a listing that fits age and floor scores full'
);
select ok(
  (select tags @> '{age,floor}' from result where request_id = '5c100000-0000-0000-0000-000000000000'
     and property_id = '7c100000-0000-0000-0000-000000000000'),
  'fitting age and floor are tagged'
);
select is(
  (select score from result where request_id = '5c100000-0000-0000-0000-000000000000'
     and property_id = '7c200000-0000-0000-0000-000000000000')::int,
  95, 'a building too old loses its half of the points'
);
select ok(
  (select not tags @> '{age}' and tags @> '{floor}' from result
   where request_id = '5c100000-0000-0000-0000-000000000000'
     and property_id = '7c200000-0000-0000-0000-000000000000'),
  'only the fitting floor is tagged'
);
select is(
  (select score from result where request_id = '5c100000-0000-0000-0000-000000000000'
     and property_id = '7c300000-0000-0000-0000-000000000000')::int,
  95, 'a listing that does not say scores half'
);
select is(
  (select score from result where request_id = '5c200000-0000-0000-0000-000000000000'
     and property_id = '7c200000-0000-0000-0000-000000000000')::int,
  100, 'a malformed preference is ignored'
);
select is(
  (select score from result where request_id = '5c300000-0000-0000-0000-000000000000'
     and property_id = '7c400000-0000-0000-0000-000000000000')::int,
  100, 'land with the wanted zoning and its own deed scores full'
);
select is(
  (select score from result where request_id = '5c300000-0000-0000-0000-000000000000'
     and property_id = '7c500000-0000-0000-0000-000000000000')::int,
  90, 'wrong zoning and a shared deed lose the feature points'
);

-- Changing the floor re-runs matching
update public.match_jobs set status = 'done' where org_id = '0c000000-0000-0000-0000-000000000000';
update public.properties set floor = 7 where id = '7c100000-0000-0000-0000-000000000000';
select is(
  (select count(*) from public.match_jobs
   where target_id = '7c100000-0000-0000-0000-000000000000' and status = 'pending')::int,
  1, 'a floor change queues a job'
);

select * from finish();
rollback;
