-- FR-PROP-13: a colleague's change request notifies the listing's agent, with no note in the
-- payload; the agent asking on their own listing gets no notice.
-- All data is synthetic and rolled back. CI only (ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000000', 'f1@example.test'),
  ('f2000000-0000-0000-0000-000000000000', 'f2@example.test');
insert into public.organizations (id, name) values
  ('0f000000-0000-0000-0000-000000000000', 'Office F');
insert into public.profiles (id, org_id, name, role) values
  ('f1000000-0000-0000-0000-000000000000', '0f000000-0000-0000-0000-000000000000', 'Agent F', 'staff'),
  ('f2000000-0000-0000-0000-000000000000', '0f000000-0000-0000-0000-000000000000', 'Staff F', 'staff');
insert into public.properties (id, org_id, agent_id, kind, transactions, price_sale) values
  ('7f100000-0000-0000-0000-000000000000', '0f000000-0000-0000-0000-000000000000',
   'f1000000-0000-0000-0000-000000000000', 'residential', '{sale}', 2000000);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f2000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
insert into public.property_change_requests (property_id, note)
values ('7f100000-0000-0000-0000-000000000000', 'Fiyat güncel değil');

select set_config('request.jwt.claims', '{"sub":"f1000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select is(
  (select count(*) from public.notifications where kind = 'change_request')::int,
  1, 'the agent is notified of a colleague''s change request'
);
select is(
  (select payload ->> 'requested_by' from public.notifications where kind = 'change_request'),
  'f2000000-0000-0000-0000-000000000000', 'the notice names who asked'
);
select ok(
  (select not payload ? 'note' from public.notifications where kind = 'change_request'),
  'the note is not copied into the notice'
);

-- The agent asking on their own listing: no notice
insert into public.property_change_requests (property_id, note)
values ('7f100000-0000-0000-0000-000000000000', 'Kendime not');
select is(
  (select count(*) from public.notifications where kind = 'change_request')::int,
  1, 'no notice for the agent''s own request'
);

select * from finish();
rollback;
