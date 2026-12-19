-- FR-NOTIF-02: the Web Push queue the deliver-push function drains. Synthetic, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000000', 'f1@example.test'),
  ('f2000000-0000-0000-0000-000000000000', 'f2@example.test');
insert into public.organizations (id, name) values ('0f100000-0000-0000-0000-000000000000', 'Office F');
insert into public.profiles (id, org_id, name, role, notification_prefs) values
  ('f1000000-0000-0000-0000-000000000000', '0f100000-0000-0000-0000-000000000000', 'F1', 'admin', '{}'),
  ('f2000000-0000-0000-0000-000000000000', '0f100000-0000-0000-0000-000000000000', 'F2', 'staff', '{}');
-- F1 has two devices, F2 none
insert into public.push_subscriptions (org_id, user_id, endpoint, p256dh, auth_secret) values
  ('0f100000-0000-0000-0000-000000000000', 'f1000000-0000-0000-0000-000000000000',
   'https://push.example.test/a', 'key-a', 'auth-a'),
  ('0f100000-0000-0000-0000-000000000000', 'f1000000-0000-0000-0000-000000000000',
   'https://push.example.test/b', 'key-b', 'auth-b');

insert into public.notifications (id, org_id, user_id, kind) values
  ('ff000001-0000-0000-0000-000000000000', '0f100000-0000-0000-0000-000000000000',
   'f1000000-0000-0000-0000-000000000000', 'match'),
  ('ff000002-0000-0000-0000-000000000000', '0f100000-0000-0000-0000-000000000000',
   'f2000000-0000-0000-0000-000000000000', 'match');

-- ---------------------------------------------------------------- privileges
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select throws_ok($$ select * from public.claim_due_pushes() $$, '42501', null,
  'a signed-in user cannot claim pushes');
select throws_ok($$ select public.finish_push('ff000001-0000-0000-0000-000000000000') $$,
  '42501', null, 'a signed-in user cannot finish pushes');
reset role;

-- ---------------------------------------------------------------- claim
set local role service_role;
select results_eq(
  $$ select id, jsonb_array_length(devices) from public.claim_due_pushes() where id::text like 'ff%' $$,
  $$ values ('ff000001-0000-0000-0000-000000000000'::uuid, 2) $$,
  'only a user with devices is claimed, with all their devices'
);
select is((select count(*)::int from public.claim_due_pushes() where id::text like 'ff%'), 0,
  'a claimed push is leased');
reset role;

-- ---------------------------------------------------------------- finish
set local role service_role;
select public.finish_push('ff000001-0000-0000-0000-000000000000', null,
  array['https://push.example.test/a'], array['https://push.example.test/b']);
reset role;
select is(
  (select array_agg(endpoint) from public.push_subscriptions
   where user_id = 'f1000000-0000-0000-0000-000000000000'),
  array['https://push.example.test/b'],
  'an expired device is removed'
);
select ok(
  (select push_sent_at is not null and push_error is null
   from public.notifications where id = 'ff000001-0000-0000-0000-000000000000'),
  'a delivered push is marked sent'
);
select ok(
  (select last_used_at is not null from public.push_subscriptions
   where endpoint = 'https://push.example.test/b'),
  'the device that took it is marked as used'
);

-- A failure keeps the error and comes back after the backoff
insert into public.notifications (id, org_id, user_id, kind) values
  ('ff000003-0000-0000-0000-000000000000', '0f100000-0000-0000-0000-000000000000',
   'f1000000-0000-0000-0000-000000000000', 'change_request');
set local role service_role;
select is((select count(*)::int from public.claim_due_pushes() where id::text like 'ff%'), 1,
  'a new push is claimed');
select public.finish_push('ff000003-0000-0000-0000-000000000000', 'push service HTTP 500');
reset role;
select is((select push_error from public.notifications where id = 'ff000003-0000-0000-0000-000000000000'),
  'push service HTTP 500', 'the error is kept');

-- Released pushes are due again with their attempt back
update public.notifications set push_next_at = null where id = 'ff000003-0000-0000-0000-000000000000';
set local role service_role;
select public.release_pushes(array(select id from public.claim_due_pushes() where id::text like 'ff%'));
reset role;
select is((select push_attempts::int from public.notifications where id = 'ff000003-0000-0000-0000-000000000000'),
  1, 'a released push keeps only the attempt that really failed');

-- Turning push off stops what is waiting
update public.profiles set notification_prefs = '{"push": false}'
  where id = 'f1000000-0000-0000-0000-000000000000';
set local role service_role;
select is((select count(*)::int from public.claim_due_pushes() where id::text like 'ff%'), 0,
  'turning push off stops a waiting push');
reset role;

-- ---------------------------------------------------------------- the cron jobs
select is(app.kick_delivery('deliver-push'), false, 'without Vault settings the job does nothing');
select ok(
  (select count(*) = 2 from cron.job
   where jobname in ('email-delivery', 'push-delivery') and schedule = '* * * * *'),
  'both delivery jobs run every minute'
);

select * from finish();
rollback;
