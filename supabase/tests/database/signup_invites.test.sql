-- Sign-up, invitations, member administration and plan limits (M2, FR-AUTH-01..04, PRD §7.16).
-- All data is synthetic and rolled back. CI only (ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-000000000000', 'owner@example.test'),
  ('c2000000-0000-0000-0000-000000000000', 'new@example.test'),
  ('c3000000-0000-0000-0000-000000000000', 'other@example.test'),
  ('c4000000-0000-0000-0000-000000000000', 'third@example.test');

-- ---------------------------------------------------------------- anon
set local role anon;
select throws_ok(
  $$ select public.create_office('X', 'Y') $$,
  '42501', null,
  'anon cannot open an office'
);
reset role;

-- ---------------------------------------------------------------- c1 opens an office
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-0000-0000-000000000000","role":"authenticated","email":"owner@example.test"}', true);

select lives_ok(
  $$ select public.create_office('  Deniz Emlak ', 'Ali Veli') $$,
  'a signed-in user without an office opens one'
);
select row_eq(
  $$ select o.name, o.plan_id, p.name, p.role
     from public.profiles p join public.organizations o on o.id = p.org_id
     where p.id = 'c1000000-0000-0000-0000-000000000000' $$,
  row('Deniz Emlak'::text, 'free'::text, 'Ali Veli'::text, 'admin'::text),
  'the office starts on the free plan and its founder is admin'
);
select throws_ok(
  $$ select public.create_office('Second', 'Ali') $$,
  '23505', null,
  'a member cannot open a second office'
);
select is(
  (select user_count from public.org_usage),
  1,
  'the usage counter shows one user'
);

-- Invitations. Free plan: one user, the founder, so even the first invitation is refused.
create temp table tokens (name text primary key, token text);
grant all on tokens to authenticated;
select throws_ok(
  $$ select public.create_invitation('new@example.test') $$,
  'P0001', 'plan_limit:max_users',
  'the free plan has no seat for an invitation'
);

-- Upgrade the plan as the platform would
reset role;
update public.organizations set plan_id = 'standard';
set local role authenticated;

insert into tokens
select 'new', public.create_invitation(' New@Example.test ', 'staff') ->> 'token';
select is(
  (select email from public.invitations),
  'new@example.test',
  'the address is stored lowercased and trimmed'
);
select throws_ok(
  $$ select count(*) from public.invitation_tokens $$,
  '42501', null,
  'clients cannot read invitation tokens'
);
select throws_ok(
  $$ select public.create_invitation('owner@example.test') $$,
  '23505', null,
  'a member cannot be invited again'
);

insert into tokens
select 'other', public.create_invitation('other@example.test', 'admin') ->> 'token';
insert into tokens
select 'new2', public.create_invitation('new@example.test') ->> 'token';
select is(
  (select count(*)::int from public.invitations where email = 'new@example.test' and revoked_at is null),
  1,
  're-inviting an address replaces its open invitation'
);

-- ---------------------------------------------------------------- c2 accepts
select set_config('request.jwt.claims', '{"sub":"c2000000-0000-0000-0000-000000000000","role":"authenticated","email":"new@example.test"}', true);
select is(
  public.peek_invitation((select token from tokens where name = 'new2')) ->> 'office_name',
  'Deniz Emlak',
  'the invitee sees the office name before accepting'
);
select is(
  public.peek_invitation((select token from tokens where name = 'new')),
  null,
  'a replaced invitation reveals nothing'
);
select throws_ok(
  format($$ select public.accept_invitation(%L, 'Yeni') $$, (select token from tokens where name = 'new')),
  'P0002', null,
  'a replaced invitation cannot be accepted'
);
select throws_ok(
  format($$ select public.accept_invitation(%L, 'Yeni') $$, (select token from tokens where name = 'other')),
  '42501', null,
  'an invitation for another address cannot be used'
);
select throws_ok(
  $$ select public.accept_invitation('not-a-token', 'Yeni') $$,
  'P0002', null,
  'an unknown token is refused'
);
select lives_ok(
  format($$ select public.accept_invitation(%L, 'Yeni Danışman') $$, (select token from tokens where name = 'new2')),
  'the invitee joins with their own address'
);
select row_eq(
  $$ select role, is_active from public.profiles where id = 'c2000000-0000-0000-0000-000000000000' $$,
  row('staff'::text, true),
  'the new member has the invited role'
);
select throws_ok(
  format($$ select public.accept_invitation(%L, 'Again') $$, (select token from tokens where name = 'new2')),
  '23505', null,
  'an invitation is used once'
);
select throws_ok(
  $$ select public.create_invitation('third@example.test') $$,
  '42501', null,
  'staff cannot invite'
);
select throws_ok(
  $$ select public.set_member('c1000000-0000-0000-0000-000000000000', 'staff', true) $$,
  '42501', null,
  'staff cannot change members'
);

-- ---------------------------------------------------------------- c1 manages members
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-0000-0000-000000000000","role":"authenticated","email":"owner@example.test"}', true);
select throws_ok(
  $$ select public.set_member('c1000000-0000-0000-0000-000000000000', 'staff', true) $$,
  'P0001', 'last_admin',
  'the last admin cannot step down'
);
select lives_ok(
  $$ select public.set_member('c2000000-0000-0000-0000-000000000000', 'admin', true) $$,
  'the admin promotes a member'
);
select lives_ok(
  $$ select public.set_member('c1000000-0000-0000-0000-000000000000', 'staff', true) $$,
  'with a second admin the first may step down'
);
select set_config('request.jwt.claims', '{"sub":"c2000000-0000-0000-0000-000000000000","role":"authenticated","email":"new@example.test"}', true);
select lives_ok(
  $$ select public.set_member('c1000000-0000-0000-0000-000000000000', 'staff', false) $$,
  'an admin deactivates a member'
);
select is(
  (select permission_version from public.profiles where id = 'c1000000-0000-0000-0000-000000000000'),
  3,
  'role and status changes move the permission version (clients re-pull)'
);
select lives_ok(
  $$ select public.revoke_invitation((select id from public.invitations where email = 'other@example.test' and revoked_at is null)) $$,
  'an admin revokes an open invitation'
);

-- ---------------------------------------------------------------- plan limits
reset role;
update public.organizations set plan_id = 'free';
insert into public.persons (id, org_id, owner_id, name)
select 'd1000000-0000-0000-0000-000000000000', org_id, id, 'Müşteri'
from public.profiles where id = 'c2000000-0000-0000-0000-000000000000';
insert into public.properties (org_id, agent_id, kind, transactions, price_sale)
select org_id, id, 'land', '{sale}', 1000 from public.profiles, generate_series(1, 30)
where id = 'c2000000-0000-0000-0000-000000000000';

set local role authenticated;
select is(
  (select property_count from public.org_usage),
  30,
  'the property counter follows inserts'
);
select throws_ok(
  $$ insert into public.properties (kind, transactions, price_sale) values ('land', '{sale}', 1) $$,
  'P0001', 'plan_limit:max_properties',
  'the 31st property does not fit the free plan'
);
update public.properties set deleted_at = now()
where id = (select id from public.properties limit 1);
select lives_ok(
  $$ insert into public.properties (kind, transactions, price_sale) values ('land', '{sale}', 1) $$,
  'a property in the trash frees its slot'
);
select throws_ok(
  $$ update public.properties set deleted_at = null where deleted_at is not null $$,
  'P0001', 'plan_limit:max_properties',
  'a restore that would exceed the plan is refused'
);
select is(
  (select property_count from public.org_usage),
  30,
  'the counter ignores the trash'
);

select * from finish();
rollback;
