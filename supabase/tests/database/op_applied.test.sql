-- Sync: op_applied tells a write the server already applied from one it refused, and only for
-- the caller's own ops. The notification preference check is validated, so old rows conform.
-- All data is synthetic and rolled back. CI only (ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id, email) values
  ('c8000000-0000-0000-0000-000000000000', 'c8@example.test'),
  ('c9000000-0000-0000-0000-000000000000', 'c9@example.test');
insert into public.organizations (id, name) values ('0c800000-0000-0000-0000-000000000000', 'Office C8');
insert into public.profiles (id, org_id, name, role) values
  ('c8000000-0000-0000-0000-000000000000', '0c800000-0000-0000-0000-000000000000', 'C8', 'admin'),
  ('c9000000-0000-0000-0000-000000000000', '0c800000-0000-0000-0000-000000000000', 'C9', 'staff');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c8000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select set_config('request.headers', '{"x-op-id":"0e000000-0000-0000-0000-0000000000c8"}', true);
insert into public.persons (org_id, owner_id, name)
values ('0c800000-0000-0000-0000-000000000000', 'c8000000-0000-0000-0000-000000000000', 'Ali Can');
select set_config('request.headers', '', true);

select ok(public.op_applied('0e000000-0000-0000-0000-0000000000c8'), 'an applied op is known');
select ok(not public.op_applied('0e000000-0000-0000-0000-0000000000c9'), 'an unknown op is not');

select set_config('request.jwt.claims', '{"sub":"c9000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select ok(not public.op_applied('0e000000-0000-0000-0000-0000000000c8'),
  'another user cannot see someone else''s ops');

reset role;
select ok(
  (select convalidated from pg_constraint where conname = 'profiles_notification_prefs_shape'),
  'the preference check is validated'
);
select throws_ok(
  $$ update public.profiles set notification_prefs = '{"push": "yes"}'
     where id = 'c8000000-0000-0000-0000-000000000000' $$,
  '23514', null, 'malformed preferences are refused'
);

select * from finish();
rollback;
