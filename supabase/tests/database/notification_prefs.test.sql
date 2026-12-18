-- FR-NOTIF-02: notification channels follow the user's choices, and quiet hours delay push and
-- e-mail to the end of the window (Turkey time). All data is synthetic and rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

select is(app.notification_channels('{}', 'match'), array['in_app', 'push'],
  'by default: in-app and push');
select is(app.notification_channels('{"push": false, "email": true}', 'match'),
  array['in_app', 'email'], 'push off, e-mail on');
select is(app.notification_channels('{"email": true, "muted": ["match"]}', 'match'),
  array['in_app'], 'a muted kind stays in the app');
select is(app.notification_channels('{"email": true, "muted": ["match"]}', 'change_request'),
  array['in_app', 'push', 'email'], 'other kinds are not muted');

-- 22:00–08:00 quiet, times in Turkey (UTC+3)
select is(app.notification_send_at(null, null, '2026-12-18 20:00+03'),
  '2026-12-18 20:00+03'::timestamptz, 'no quiet hours: now');
select is(app.notification_send_at('22:00', '08:00', '2026-12-18 20:00+03'),
  '2026-12-18 20:00+03'::timestamptz, 'outside the window: now');
select is(app.notification_send_at('22:00', '08:00', '2026-12-18 23:30+03'),
  '2026-12-19 08:00+03'::timestamptz, 'late evening: next morning');
select is(app.notification_send_at('22:00', '08:00', '2026-12-19 03:00+03'),
  '2026-12-19 08:00+03'::timestamptz, 'after midnight: the same morning');
select is(app.notification_send_at('13:00', '14:00', '2026-12-18 13:15+03'),
  '2026-12-18 14:00+03'::timestamptz, 'a daytime window ends the same day');

-- The trigger applies both to a real row
insert into auth.users (id, email) values ('b7000000-0000-0000-0000-000000000000', 'b7@example.test');
insert into public.organizations (id, name) values ('0b700000-0000-0000-0000-000000000000', 'Office B7');
insert into public.profiles (id, org_id, name, role, notification_prefs) values
  ('b7000000-0000-0000-0000-000000000000', '0b700000-0000-0000-0000-000000000000', 'B7', 'admin',
   '{"push": false, "email": true}');
insert into public.notifications (org_id, user_id, kind)
values ('0b700000-0000-0000-0000-000000000000', 'b7000000-0000-0000-0000-000000000000', 'match');
select is((select channels from public.notifications
           where user_id = 'b7000000-0000-0000-0000-000000000000'),
  array['in_app', 'email'], 'a new notification gets the user''s channels');

select * from finish();
rollback;
