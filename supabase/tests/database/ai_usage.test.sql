-- AI allowance: each user gets the plan's monthly units, a refund gives one back, and other users'
-- counters stay private. All data is synthetic and rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into public.plans (id, limits) values ('ai_test', '{"ai_requests_per_user_month": 2}');
insert into auth.users (id, email) values
  ('ac000001-0000-0000-0000-000000000000', 'ai1@example.test'),
  ('ac000002-0000-0000-0000-000000000000', 'ai2@example.test'),
  ('ac000003-0000-0000-0000-000000000000', 'ai3@example.test');
insert into public.organizations (id, name, plan_id) values
  ('0a100000-0000-0000-0000-000000000000', 'Office AI', 'ai_test'),
  ('0a200000-0000-0000-0000-000000000000', 'Office AI 2', 'ai_test');
insert into public.profiles (id, org_id, name, role, is_active) values
  ('ac000001-0000-0000-0000-000000000000', '0a100000-0000-0000-0000-000000000000', 'AI 1', 'admin', true),
  ('ac000002-0000-0000-0000-000000000000', '0a100000-0000-0000-0000-000000000000', 'AI 2', 'staff', true),
  ('ac000003-0000-0000-0000-000000000000', '0a200000-0000-0000-0000-000000000000', 'AI 3', 'admin', false);

select ok(not has_function_privilege('anon', 'public.use_ai_request()', 'execute'),
  'anon cannot take a unit');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ac000001-0000-0000-0000-000000000000","role":"authenticated"}', true);
select is(public.use_ai_request(), 1, 'the first unit leaves one');
select is(public.use_ai_request(), 0, 'the second unit leaves none');
select throws_ok($$ select public.use_ai_request() $$, 'P0001', 'ai_limit_reached',
  'past the monthly cap');
select is((select used from public.my_ai_usage()), 2, 'a refused unit is not counted');
select public.refund_ai_request();
select is((select (used, cap)::text from public.my_ai_usage()), '(1,2)', 'a refund gives one back');
select is(public.use_ai_request(), 0, 'the refunded unit can be used again');

-- Another user of the same office has their own allowance and sees only their own row
select set_config('request.jwt.claims', '{"sub":"ac000002-0000-0000-0000-000000000000","role":"authenticated"}', true);
select is(public.use_ai_request(), 1, 'each user has their own allowance');
select is((select count(*)::int from public.ai_usage), 1, 'only one''s own counter is visible');
select throws_ok($$ insert into public.ai_usage (user_id, month, org_id) values
  ('ac000002-0000-0000-0000-000000000000', '2026-01-01', '0a100000-0000-0000-0000-000000000000') $$,
  '42501', null, 'counters are not written directly');
select public.refund_ai_request();
select public.refund_ai_request();
select is((select used from public.my_ai_usage()), 0, 'a refund never goes below zero');

-- An inactive user gets nothing
select set_config('request.jwt.claims', '{"sub":"ac000003-0000-0000-0000-000000000000","role":"authenticated"}', true);
select throws_ok($$ select public.use_ai_request() $$, '42501', 'ai_not_allowed',
  'an inactive user cannot use AI');
reset role;

-- No cap in the plan: no limit, and null left
update public.plans set limits = '{}' where id = 'ai_test';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ac000001-0000-0000-0000-000000000000","role":"authenticated"}', true);
select is(public.use_ai_request(), null, 'a plan without a cap has no limit');
reset role;

select * from finish();
rollback;
