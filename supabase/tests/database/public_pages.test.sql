-- M10 public pages: only the agent or an admin shares, anyone reads a shared listing through
-- its code, the page never carries the address or private data, and it closes with the listing.
-- All data is synthetic and rolled back. CI only (ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000000', 'd1@example.test'),
  ('d2000000-0000-0000-0000-000000000000', 'd2@example.test'),
  ('e1000000-0000-0000-0000-000000000000', 'e1@example.test');
insert into public.organizations (id, name) values
  ('0d000000-0000-0000-0000-000000000000', 'Office D'),
  ('0e000000-0000-0000-0000-000000000000', 'Office E');
insert into public.profiles (id, org_id, name, role, phone_e164) values
  ('d1000000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000', 'Agent D', 'staff', '+905321112233'),
  ('d2000000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000', 'Staff D', 'staff', null),
  ('e1000000-0000-0000-0000-000000000000', '0e000000-0000-0000-0000-000000000000', 'Admin E', 'admin', null);
insert into public.properties
  (id, org_id, agent_id, kind, transactions, price_sale, title, address, lat, lng, details) values
  ('7d100000-0000-0000-0000-000000000000', '0d000000-0000-0000-0000-000000000000',
   'd1000000-0000-0000-0000-000000000000', 'residential', '{sale}', 4500000, 'Deniz manzaralı 3+1',
   'Gizli Sokak No: 7', 41.0, 29.0, '{"elevator": true, "occupancy": "tenant"}');

set local role authenticated;

-- A colleague who is not the agent cannot share
select set_config('request.jwt.claims', '{"sub":"d2000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select throws_ok(
  $$ select public.share_property('7d100000-0000-0000-0000-000000000000') $$,
  '42501', null, 'only the agent or an admin shares a property'
);

select set_config('request.jwt.claims', '{"sub":"d1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select set_config('test.code', public.share_property('7d100000-0000-0000-0000-000000000000'), true);
select matches(current_setting('test.code'), '^[0-9a-f]{16}$', 'sharing returns a random code');
select is(
  public.share_property('7d100000-0000-0000-0000-000000000000'), current_setting('test.code'),
  'sharing again keeps the same code'
);

-- Another office does not see the link
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select is((select count(*) from public.qr_links)::int, 0, 'links stay inside the office');

-- Anyone, signed in or not, reads the page
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(
  public.public_property(current_setting('test.code')) ->> 'title', 'Deniz manzaralı 3+1',
  'the public page shows the listing'
);
select ok(
  not (public.public_property(current_setting('test.code')) ?| array['address', 'lat', 'lng', 'code']),
  'the page carries no address, coordinates or office number'
);
select is(
  public.public_property(current_setting('test.code')) -> 'details',
  '{"elevator": true}'::jsonb,
  'only public details are shown (not who lives there)'
);
select is(public.public_property('0000000000000000'), null, 'an unknown code shows nothing');
select throws_ok(
  $$ select public.public_property_photos(current_setting('test.code')) $$,
  '42501', null, 'photo paths are for the server only'
);
select throws_ok(
  $$ select public.share_property('7d100000-0000-0000-0000-000000000000') $$,
  '42501', null, 'a visitor cannot share'
);

reset role;
insert into public.property_media (org_id, property_id, kind, storage_path) values
  ('0d000000-0000-0000-0000-000000000000', '7d100000-0000-0000-0000-000000000000', 'photo',
   '0d000000-0000-0000-0000-000000000000/properties/7d100000-0000-0000-0000-000000000000/photo/a.jpg');
select throws_ok(
  $$ insert into public.property_media (org_id, property_id, kind, storage_path) values
       ('0d000000-0000-0000-0000-000000000000', '7d100000-0000-0000-0000-000000000000', 'photo',
        '0e000000-0000-0000-0000-000000000000/properties/7e100000-0000-0000-0000-000000000000/doc/contract.pdf') $$,
  '23514', null, 'a media row cannot point at another office''s file'
);
-- A row that slipped in before the check (dropped here, rolled back) is still never signed
alter table public.property_media drop constraint property_media_own_path;
insert into public.property_media (org_id, property_id, kind, storage_path) values
  ('0d000000-0000-0000-0000-000000000000', '7d100000-0000-0000-0000-000000000000', 'photo',
   '0d000000-0000-0000-0000-000000000000/properties/7d100000-0000-0000-0000-000000000000/photo/../doc/x.pdf');
set local role service_role;
select is(
  public.public_property_photos(current_setting('test.code')),
  array['0d000000-0000-0000-0000-000000000000/properties/7d100000-0000-0000-0000-000000000000/photo/a.jpg'],
  'the server gets only the page''s own photo paths'
);

-- The page closes when the listing is sold, and when the agent stops sharing
reset role;
update public.properties set status = 'sold' where id = '7d100000-0000-0000-0000-000000000000';
select is(public.public_property(current_setting('test.code')), null, 'a sold listing is not shown');
update public.properties set status = 'active' where id = '7d100000-0000-0000-0000-000000000000';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select public.unshare_property('7d100000-0000-0000-0000-000000000000');
select is(public.public_property(current_setting('test.code')), null, 'an unshared code shows nothing');

select * from finish();
rollback;
