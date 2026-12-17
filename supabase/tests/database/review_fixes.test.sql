-- Review fixes of M1–M5: anonymised persons stay frozen, required_features must be an array and
-- the matcher survives a bad stored value. All data is synthetic and rolled back. CI only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000000', 'a1@example.test');
insert into public.organizations (id, name) values
  ('0a000000-0000-0000-0000-000000000000', 'Office A');
insert into public.profiles (id, org_id, name, role) values
  ('a1000000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'Admin A', 'admin');
insert into public.persons (id, org_id, owner_id, name, deleted_at, anonymized_at) values
  ('9a100000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000',
   'a1000000-0000-0000-0000-000000000000', 'Silinmiş kişi', now() - interval '40 days', now()),
  ('9a200000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000',
   'a1000000-0000-0000-0000-000000000000', 'Ayşe Yılmaz', null, null);
insert into public.properties (id, org_id, agent_id, kind, transactions, price_sale) values
  ('7a100000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000',
   'a1000000-0000-0000-0000-000000000000', 'residential', '{sale}', 1000000);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);

select throws_ok(
  $$ update public.persons set name = 'Yeni ad' where id = '9a100000-0000-0000-0000-000000000000' $$,
  '42501', 'person is anonymised',
  'an anonymised person cannot be edited, even by an admin'
);
select throws_ok(
  $$ insert into public.contact_log (person_id, channel, note)
     values ('9a100000-0000-0000-0000-000000000000', 'phone', 'x') $$,
  '42501', 'person is anonymised',
  'no new contact notes for an anonymised person'
);
select throws_ok(
  $$ insert into public.requests (person_id, kind, transactions)
     values ('9a100000-0000-0000-0000-000000000000', 'residential', '{sale}') $$,
  '42501', 'person is anonymised',
  'no new requests for an anonymised person'
);
select lives_ok(
  $$ update public.persons set name = 'Ayşe Kaya' where id = '9a200000-0000-0000-0000-000000000000' $$,
  'ordinary persons are still editable'
);
select lives_ok(
  $$ insert into public.contact_log (person_id, channel, note)
     values ('9a200000-0000-0000-0000-000000000000', 'phone', 'Aradı') $$,
  'ordinary persons still get contact notes'
);

-- required_features
select throws_ok(
  $$ insert into public.requests (person_id, kind, transactions, preferences)
     values ('9a200000-0000-0000-0000-000000000000', 'residential', '{sale}',
             '{"required_features": "elevator"}') $$,
  '23514', null,
  'required_features must be an array'
);
select lives_ok(
  $$ insert into public.requests (id, person_id, kind, transactions, preferences)
     values ('5a200000-0000-0000-0000-000000000000', '9a200000-0000-0000-0000-000000000000',
             'residential', '{sale}', '{"required_features": ["elevator"]}') $$,
  'an array of features is accepted'
);
reset role;

-- The migration cleaned legacy values, so the check holds for every row (old rows stay updatable)
select ok(
  (select convalidated from pg_constraint where conname = 'requests_required_features_array'),
  'the required_features check is validated for existing rows'
);

-- A bad value written before the check existed does not break matching
alter table public.requests drop constraint requests_required_features_array;
update public.requests set preferences = '{"required_features": null}'
where id = '5a200000-0000-0000-0000-000000000000';
select lives_ok(
  $$ select app.run_match_job('0a000000-0000-0000-0000-000000000000', 'request',
                              '5a200000-0000-0000-0000-000000000000') $$,
  'a malformed stored preference does not fail the job'
);
select is(
  (select score from public.matches where request_id = '5a200000-0000-0000-0000-000000000000'),
  100::smallint,
  'a malformed preference counts as no preference'
);

select * from finish();
rollback;
