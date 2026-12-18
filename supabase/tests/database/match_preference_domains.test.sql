-- Matching ignores preferences outside the client's schema (ages, floors, zoning types) and gives
-- half credit to a listing that does not say whether its deed is shared.
-- All data is synthetic and rolled back. CI only (ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000000', 'd1@example.test');
insert into public.organizations (id, name) values
  ('0d000000-0000-0000-0000-000000000000', 'Office D');
insert into public.profiles (id, org_id, name, role) values
  ('d1000000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000', 'Admin D', 'admin');

-- Codes above the real ranges so a seeded database cannot collide
insert into public.provinces (id, name, name_normalized) values (9036, 'MANİSA', 'manisa');
insert into public.districts (id, province_id, name, name_normalized) values
  (92101, 9036, 'YUNUSEMRE', 'yunusemre');
insert into public.neighborhoods (id, district_id, name, name_normalized) values
  (9210101, 92101, 'Muradiye', 'muradiye');

insert into public.persons (id, org_id, owner_id, name) values
  ('9d100000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000',
   'd1000000-0000-0000-0000-000000000000', 'Can Demir');

insert into public.requests (id, org_id, person_id, kind, transactions, preferences) values
  -- A negative age and a fractional floor: no wish at all
  ('5d100000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000',
   '9d100000-0000-0000-0000-000000000000', 'residential', '{sale}',
   '{"max_building_age": -1, "floor_min": 1.5}'),
  -- Only unknown zoning types: no wish
  ('5d200000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000',
   '9d100000-0000-0000-0000-000000000000', 'land', '{sale}',
   '{"zoning": ["unknown"]}'),
  -- A known type next to an unknown one keeps the known one
  ('5d300000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000',
   '9d100000-0000-0000-0000-000000000000', 'land', '{sale}',
   '{"zoning": ["unknown", "residential"]}'),
  -- No shared deed
  ('5d400000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000',
   '9d100000-0000-0000-0000-000000000000', 'land', '{sale}',
   '{"shared_deed_ok": false}');

insert into public.properties
  (id, org_id, agent_id, kind, transactions, price_sale, floor, neighborhood_id, details) values
  ('7d100000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000',
   'd1000000-0000-0000-0000-000000000000', 'residential', '{sale}', 3000000, 0, 9210101,
   '{"building_age": 30}'),
  ('7d200000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000',
   'd1000000-0000-0000-0000-000000000000', 'land', '{sale}', 1000000, null, 9210101,
   '{"zoning": "industrial", "shared_deed": false}'),
  ('7d300000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000',
   'd1000000-0000-0000-0000-000000000000', 'land', '{sale}', 1000000, null, 9210101,
   '{"zoning": "residential"}');

create temp table result as
select * from app.match_pairs('0d000000-0000-0000-0000-000000000000');

select is(
  (select score from result where request_id = '5d100000-0000-0000-0000-000000000000'
     and property_id = '7d100000-0000-0000-0000-000000000000')::int,
  100, 'an out-of-range age and a fractional floor are ignored'
);
select is(
  (select score from result where request_id = '5d200000-0000-0000-0000-000000000000'
     and property_id = '7d200000-0000-0000-0000-000000000000')::int,
  100, 'unknown zoning types are ignored'
);
select is(
  (select score from result where request_id = '5d300000-0000-0000-0000-000000000000'
     and property_id = '7d300000-0000-0000-0000-000000000000')::int,
  100, 'a known zoning type next to an unknown one still matches'
);
select is(
  (select score from result where request_id = '5d300000-0000-0000-0000-000000000000'
     and property_id = '7d200000-0000-0000-0000-000000000000')::int,
  90, 'and still rules out other zoning'
);
select is(
  (select score from result where request_id = '5d400000-0000-0000-0000-000000000000'
     and property_id = '7d300000-0000-0000-0000-000000000000')::int,
  95, 'a listing that does not say whether its deed is shared scores half'
);
select ok(
  (select not tags @> '{deed}' from result where request_id = '5d400000-0000-0000-0000-000000000000'
     and property_id = '7d300000-0000-0000-0000-000000000000'),
  'and is not tagged for it'
);

select * from finish();
rollback;
