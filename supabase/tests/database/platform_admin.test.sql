-- FR-PLT: only a platform admin lists offices, changes plan and status, and answers tickets;
-- the sender then reads the answer. All data is synthetic and rolled back. CI only (ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email) values
  ('a9000000-0000-0000-0000-000000000000', 'platform@example.test'),
  ('a1000000-0000-0000-0000-000000000000', 'a1@example.test');
insert into public.organizations (id, name) values
  ('0a900000-0000-0000-0000-000000000000', 'Platform Office'),
  ('0a100000-0000-0000-0000-000000000000', 'Office A1');
insert into public.profiles (id, org_id, name, role) values
  ('a9000000-0000-0000-0000-000000000000', '0a900000-0000-0000-0000-000000000000', 'Platform', 'admin'),
  ('a1000000-0000-0000-0000-000000000000', '0a100000-0000-0000-0000-000000000000', 'Admin A1', 'admin');
insert into public.platform_admins (user_id) values ('a9000000-0000-0000-0000-000000000000');

set local role authenticated;

-- An office admin: none of the platform tools
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select throws_ok($$ select * from public.platform_offices() $$, '42501', null,
  'an office admin cannot list offices');
select throws_ok(
  $$ select public.platform_set_office('0a100000-0000-0000-0000-000000000000', 'pro', 'active') $$,
  '42501', null, 'an office admin cannot change their plan');
select throws_ok($$ select * from public.platform_tickets() $$, '42501', null,
  'an office admin cannot read every ticket');
insert into public.support_tickets (id, subject, message)
values ('5a100000-0000-0000-0000-000000000000', 'Fatura', 'Paket nasıl yükselir?');

-- The platform admin
select set_config('request.jwt.claims', '{"sub":"a9000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select is(
  (select admins from public.platform_offices() where id = '0a100000-0000-0000-0000-000000000000'),
  'Admin A1', 'the office list names the office admins'
);
select lives_ok(
  $$ select public.platform_set_office('0a100000-0000-0000-0000-000000000000', 'standard', 'suspended') $$,
  'the platform admin changes plan and status'
);
select results_eq(
  $$ select plan_id, status from public.organizations where id = '0a100000-0000-0000-0000-000000000000' $$,
  $$ values ('standard'::text, 'suspended'::text) $$,
  'the office has the new plan and status'
);
select throws_ok(
  $$ select public.platform_set_office('0a100000-0000-0000-0000-000000000000', 'standard', 'closing') $$,
  '22023', null, 'closing has its own flow'
);
select is(
  (select sender || ' / ' || office from public.platform_tickets()
   where id = '5a100000-0000-0000-0000-000000000000'),
  'Admin A1 / Office A1', 'a ticket shows who sent it from which office'
);
select throws_ok(
  $$ select public.platform_answer_ticket('5a100000-0000-0000-0000-000000000000', '  ', false) $$,
  '22023', null, 'an empty answer is refused'
);
select lives_ok(
  $$ select public.platform_answer_ticket('5a100000-0000-0000-0000-000000000000', 'Ayarlardan', false) $$,
  'the platform admin answers'
);

-- The sender reads the answer
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select results_eq(
  $$ select status, answer from public.support_tickets where id = '5a100000-0000-0000-0000-000000000000' $$,
  $$ values ('answered'::text, 'Ayarlardan'::text) $$,
  'the sender sees the answer'
);

select * from finish();
rollback;
