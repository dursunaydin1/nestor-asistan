-- FR-NOTIF-02: the e-mail queue the deliver-email function drains. Synthetic, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email) values
  ('e1000000-0000-0000-0000-000000000000', 'e1@example.test'),
  ('e2000000-0000-0000-0000-000000000000', 'e2@example.test');
insert into public.organizations (id, name) values ('0e100000-0000-0000-0000-000000000000', 'Office E');
insert into public.profiles (id, org_id, name, role, notification_prefs) values
  ('e1000000-0000-0000-0000-000000000000', '0e100000-0000-0000-0000-000000000000', 'E1', 'admin',
   '{"email": true}'),
  ('e2000000-0000-0000-0000-000000000000', '0e100000-0000-0000-0000-000000000000', 'E2', 'staff',
   '{}');

-- Due: e-mail on, no quiet hours. Not due: e-mail off, already read, too old, still quiet.
insert into public.notifications (id, org_id, user_id, kind, payload) values
  ('ee000001-0000-0000-0000-000000000000', '0e100000-0000-0000-0000-000000000000',
   'e1000000-0000-0000-0000-000000000000', 'match', '{"property_id": "not-a-uuid"}'),
  ('ee000002-0000-0000-0000-000000000000', '0e100000-0000-0000-0000-000000000000',
   'e2000000-0000-0000-0000-000000000000', 'match', '{}'),
  ('ee000003-0000-0000-0000-000000000000', '0e100000-0000-0000-0000-000000000000',
   'e1000000-0000-0000-0000-000000000000', 'match', '{}'),
  ('ee000004-0000-0000-0000-000000000000', '0e100000-0000-0000-0000-000000000000',
   'e1000000-0000-0000-0000-000000000000', 'match', '{}'),
  ('ee000005-0000-0000-0000-000000000000', '0e100000-0000-0000-0000-000000000000',
   'e1000000-0000-0000-0000-000000000000', 'match', '{}');
update public.notifications set read_at = now() where id = 'ee000003-0000-0000-0000-000000000000';
update public.notifications set created_at = now() - interval '3 days'
  where id = 'ee000004-0000-0000-0000-000000000000';
update public.notifications set send_at = now() + interval '1 hour'
  where id = 'ee000005-0000-0000-0000-000000000000';

-- ---------------------------------------------------------------- privileges
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select throws_ok($$ select * from public.claim_due_emails() $$, '42501', null,
  'a signed-in user cannot claim mails');
select throws_ok($$ select public.finish_email('ee000001-0000-0000-0000-000000000000') $$,
  '42501', null, 'a signed-in user cannot mark mails sent');
reset role;
set local role anon;
select throws_ok($$ select * from public.claim_due_emails() $$, '42501', null,
  'anon cannot claim mails');
reset role;

-- ---------------------------------------------------------------- claim
set local role service_role;
select results_eq(
  $$ select id, to_email, to_name, office_name, property_title from public.claim_due_emails()
     where id::text like 'ee%' $$,
  $$ values ('ee000001-0000-0000-0000-000000000000'::uuid, 'e1@example.test', 'E1', 'Office E',
             null::text) $$,
  'only the due mail of a user who chose e-mail is claimed, with a bad property id ignored'
);
select is(
  (select count(*)::int from public.claim_due_emails() where id::text like 'ee%'),
  0,
  'a claimed mail is leased and not handed out twice'
);
reset role;

select is(
  (select email_attempts::int from public.notifications where id = 'ee000001-0000-0000-0000-000000000000'),
  1, 'the claim counts an attempt'
);

-- ---------------------------------------------------------------- finish: failure, retry, success
set local role service_role;
select lives_ok(
  $$ select public.finish_email('ee000001-0000-0000-0000-000000000000', 'Resend HTTP 500') $$,
  'a failure is recorded'
);
reset role;
select is(
  (select email_error from public.notifications where id = 'ee000001-0000-0000-0000-000000000000'),
  'Resend HTTP 500', 'the error is kept'
);
-- Backoff over: due again
update public.notifications set email_next_at = now() - interval '1 second'
  where id = 'ee000001-0000-0000-0000-000000000000';
set local role service_role;
select is(
  (select count(*)::int from public.claim_due_emails() where id::text like 'ee%'),
  1, 'after the backoff the mail is tried again'
);
select public.finish_email('ee000001-0000-0000-0000-000000000000');
reset role;
select ok(
  (select email_sent_at is not null and email_error is null
   from public.notifications where id = 'ee000001-0000-0000-0000-000000000000'),
  'a success marks the mail sent and clears the error'
);

-- Five attempts at most
update public.notifications set email_sent_at = null, email_next_at = null, email_attempts = 5
  where id = 'ee000001-0000-0000-0000-000000000000';
set local role service_role;
select is(
  (select count(*)::int from public.claim_due_emails() where id::text like 'ee%'),
  0, 'a mail is given up after five attempts'
);
reset role;

-- ---------------------------------------------------------------- current choices count
update public.notifications set email_attempts = 0, email_sent_at = null, email_error = null
  where id = 'ee000001-0000-0000-0000-000000000000';
update public.profiles set notification_prefs = '{"email": false}'
  where id = 'e1000000-0000-0000-0000-000000000000';
set local role service_role;
select is((select count(*)::int from public.claim_due_emails() where id::text like 'ee%'), 0,
  'turning e-mail off stops a mail that was still waiting');
reset role;
update public.profiles set notification_prefs = '{"email": true, "muted": ["match"]}'
  where id = 'e1000000-0000-0000-0000-000000000000';
set local role service_role;
select is((select count(*)::int from public.claim_due_emails() where id::text like 'ee%'), 0,
  'muting the kind stops it too');
reset role;
-- Quiet right now (a window around the current Turkey time)
update public.profiles set notification_prefs = '{"email": true}',
  quiet_start = ((now() at time zone 'Europe/Istanbul') - interval '1 hour')::time,
  quiet_end = ((now() at time zone 'Europe/Istanbul') + interval '1 hour')::time
  where id = 'e1000000-0000-0000-0000-000000000000';
set local role service_role;
select is((select count(*)::int from public.claim_due_emails() where id::text like 'ee%'), 0,
  'nothing goes out inside the recipient''s quiet hours');
reset role;
update public.profiles set quiet_start = null, quiet_end = null
  where id = 'e1000000-0000-0000-0000-000000000000';

-- A claimed mail the function had no time for goes back without losing its attempt
set local role service_role;
select public.release_emails(array(select id from public.claim_due_emails() where id::text like 'ee%'));
reset role;
select ok(
  (select email_attempts = 0 and email_next_at is null
   from public.notifications where id = 'ee000001-0000-0000-0000-000000000000'),
  'a released mail is due again with its attempt given back'
);

-- ---------------------------------------------------------------- the cron job
select is(app.kick_delivery('deliver-email'), false, 'without Vault settings the job does nothing');
select ok(
  exists (select 1 from cron.job where jobname = 'email-delivery' and schedule = '* * * * *'),
  'the job runs every minute'
);

select * from finish();
rollback;
