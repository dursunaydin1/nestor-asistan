-- Matching engine (M5, FR-MATCH-01..08): queueing, hard criteria, scores and tags, invalidation
-- that keeps the workflow status, notifications that never reveal a colleague's client.
-- Office A: admin a1, staff a2 (owns the client) and a3 (owns most properties). Office B: b1.
-- All data is synthetic and rolled back. CI only (ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000000', 'a1@example.test'),
  ('a2000000-0000-0000-0000-000000000000', 'a2@example.test'),
  ('a3000000-0000-0000-0000-000000000000', 'a3@example.test'),
  ('b1000000-0000-0000-0000-000000000000', 'b1@example.test');

insert into public.organizations (id, name) values
  ('0a000000-0000-0000-0000-000000000000', 'Office A'),
  ('0b000000-0000-0000-0000-000000000000', 'Office B');

insert into public.profiles (id, org_id, name, role) values
  ('a1000000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'Admin A', 'admin'),
  ('a2000000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'Staff A', 'staff'),
  ('a3000000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'Staff A2', 'staff'),
  ('b1000000-0000-0000-0000-000000000000', '0b000000-0000-0000-0000-000000000000', 'Admin B', 'admin');

-- Codes above the real ranges so a seeded database cannot collide
insert into public.provinces (id, name, name_normalized) values (9034, 'İSTANBUL', 'istanbul');
insert into public.districts (id, province_id, name, name_normalized) values
  (91001, 9034, 'KADIKÖY', 'kadıköy'),
  (91002, 9034, 'ÜSKÜDAR', 'üsküdar');
insert into public.neighborhoods (id, district_id, name, name_normalized) values
  (9100102, 91001, 'Moda', 'moda'),
  (9100201, 91002, 'Kuzguncuk', 'kuzguncuk');

insert into public.persons (id, org_id, owner_id, name) values
  ('9a200000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000', 'Ayşe Yılmaz'),
  ('9b100000-0000-0000-0000-000000000000', '0b000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000', 'Deniz Ak');

-- R: a 3+1 for sale in Kadıköy, 1.5–2.5 M, 80–120 m², with a lift and parking
insert into public.requests
  (id, org_id, person_id, kind, transactions, budget_min, budget_max, area_min, area_max, rooms,
   preferences) values
  ('5a200000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000',
   '9a200000-0000-0000-0000-000000000000', 'residential', '{sale}', 1500000, 2500000, 80, 120,
   '{3+1}', '{"required_features": ["elevator", "parking"]}');
insert into public.request_regions (org_id, request_id, province_id, district_id) values
  ('0a000000-0000-0000-0000-000000000000', '5a200000-0000-0000-0000-000000000000', 9034, 91001);

select is(
  (select count(*) from public.match_jobs
   where target_type = 'request' and target_id = '5a200000-0000-0000-0000-000000000000'
     and status = 'pending')::int,
  1,
  'a new request and its region queue a single job'
);

-- Properties of office A; all but P8 belong to a3
insert into public.properties
  (id, org_id, agent_id, kind, transactions, price_sale, price_rent, area_net, rooms,
   neighborhood_id, details) values
  -- P1 fits everything
  ('7a100000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
   'residential', '{sale}', 2000000, null, 100, '3+1', 9100102, '{"elevator": true, "parking": "closed"}'),
  -- P2 is for rent only
  ('7a200000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
   'residential', '{rent}', null, 30000, 100, '3+1', 9100102, '{}'),
  -- P3 is 16 % over budget
  ('7a300000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
   'residential', '{sale}', 2900000, null, 100, '3+1', 9100102, '{"elevator": true, "parking": "open"}'),
  -- P4 is 4 % over budget
  ('7a400000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
   'residential', '{sale}', 2600000, null, 100, '3+1', 9100102, '{"elevator": true, "parking": "open"}'),
  -- P5 is in Üsküdar
  ('7a500000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
   'residential', '{sale}', 2000000, null, 100, '3+1', 9100201, '{"elevator": true, "parking": "open"}'),
  -- P6 is commercial
  ('7a600000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
   'commercial', '{sale}', 2000000, null, 100, null, 9100102, '{}'),
  -- P7 fits only the hard criteria: big, 1+1, no lift or parking
  ('7a700000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
   'residential', '{sale}', 2000000, null, 200, '1+1', 9100102, '{"parking": "none"}'),
  -- P8 fits and belongs to the client's own agent
  ('7a800000-0000-0000-0000-000000000000', '0a000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000',
   'residential', '{sale}', 2000000, null, 100, '3+1', 9100102, '{"elevator": true}');

select is(
  (select count(*) from public.match_jobs where target_type = 'property' and status = 'pending')::int,
  8,
  'every new property queues a job'
);

select is(app.process_match_jobs(), 9, 'the queue is drained');
select is(
  (select count(*) from public.match_jobs where status <> 'done')::int,
  0,
  'no job is left pending or failed'
);

select set_eq(
  $$ select property_id from public.matches
     where request_id = '5a200000-0000-0000-0000-000000000000' $$,
  $$ values ('7a100000-0000-0000-0000-000000000000'::uuid),
            ('7a400000-0000-0000-0000-000000000000'::uuid),
            ('7a700000-0000-0000-0000-000000000000'::uuid),
            ('7a800000-0000-0000-0000-000000000000'::uuid) $$,
  'only pairs that meet kind, transaction, budget + 10 % and region match'
);

select row_eq(
  $$ select score, tags, owner_id, invalid_at is null, notified_at is not null
     from public.matches where property_id = '7a100000-0000-0000-0000-000000000000' $$,
  row(
    100::smallint,
    '{kind,transaction,budget,area,rooms,region,features}'::text[],
    'a2000000-0000-0000-0000-000000000000'::uuid,
    true, true
  ),
  'a perfect fit scores 100 with every tag and belongs to the client''s agent'
);
select row_eq(
  $$ select score, 'budget' = any (tags) from public.matches
     where property_id = '7a400000-0000-0000-0000-000000000000' $$,
  row(85::smallint, false),
  'slightly over budget still matches, with fewer points and no budget tag'
);
select row_eq(
  $$ select score, tags from public.matches
     where property_id = '7a700000-0000-0000-0000-000000000000' $$,
  row(65::smallint, '{kind,transaction,budget,region}'::text[]),
  'area, rooms and features lower the score without blocking the match'
);
select is(
  (select score_detail from public.matches where property_id = '7a700000-0000-0000-0000-000000000000'),
  '{"base": 30, "budget": 25, "area": 0, "rooms": 0, "region": 10, "features": 0}'::jsonb,
  'the score is explained part by part'
);
select is(
  (select score from public.matches where property_id = '7a800000-0000-0000-0000-000000000000'),
  95::smallint,
  'half of the required features gives half the feature points'
);

-- Notifications
select is(
  (select count(*) from public.notifications
   where user_id = 'a2000000-0000-0000-0000-000000000000' and kind = 'match')::int,
  4,
  'the client''s agent is told about each new match'
);
select is(
  (select count(*) from public.notifications
   where user_id = 'a3000000-0000-0000-0000-000000000000' and kind = 'property_match')::int,
  3,
  'a colleague is told that their property has a match'
);
select is(
  (select count(*) from public.notifications
   where user_id = 'a2000000-0000-0000-0000-000000000000' and kind = 'property_match')::int,
  0,
  'nobody is told twice about a match on their own property'
);
select is(
  (select array_agg(distinct k) from public.notifications n, jsonb_object_keys(n.payload) as k
   where n.org_id = '0a000000-0000-0000-0000-000000000000' and n.kind = 'property_match'),
  '{property_id}'::text[],
  'the colleague learns the property only: no request, client or agent (FR-MATCH-08)'
);

-- RLS: the colleague still cannot read the match itself
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select is((select count(*) from public.matches)::int, 0, 'the property''s agent sees no match rows');
select throws_ok(
  $$ select app.process_match_jobs() $$,
  '42501', null,
  'clients cannot run the engine'
);
select throws_ok(
  $$ select * from app.match_pairs('0a000000-0000-0000-0000-000000000000') $$,
  '42501', null,
  'clients cannot list candidate pairs'
);
-- a2 moves a match along the workflow
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
update public.matches set status = 'called' where property_id = '7a100000-0000-0000-0000-000000000000';
-- and the property's agent marks P1 sold
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
update public.properties set status = 'sold' where id = '7a100000-0000-0000-0000-000000000000';
reset role;

select is(app.process_match_jobs(), 1, 'a status change queues one job');
select row_eq(
  $$ select status, invalid_at is not null from public.matches
     where property_id = '7a100000-0000-0000-0000-000000000000' $$,
  row('called'::text, true),
  'a sold property invalidates the match but keeps its workflow status'
);

update public.properties set status = 'active' where id = '7a100000-0000-0000-0000-000000000000';
select app.process_match_jobs();
select row_eq(
  $$ select status, invalid_at is null from public.matches
     where property_id = '7a100000-0000-0000-0000-000000000000' $$,
  row('called'::text, true),
  'back on the market, the match is valid again with the same status'
);
select is(
  (select count(*) from public.notifications
   where org_id = '0a000000-0000-0000-0000-000000000000' and kind = 'match')::int,
  4,
  'a match that comes back is not announced again'
);

-- A price above budget + 10 % ends the match; an unrelated edit queues nothing
update public.properties set price_sale = 3000000 where id = '7a400000-0000-0000-0000-000000000000';
update public.properties set title = 'Deniz manzaralı' where id = '7a800000-0000-0000-0000-000000000000';
select is(app.process_match_jobs(), 1, 'only fields that matter for matching queue a job');
select isnt(
  (select invalid_at from public.matches where property_id = '7a400000-0000-0000-0000-000000000000'),
  null,
  'a price rise above the budget invalidates the match'
);

-- Moving the client's region to Üsküdar swaps the matches
update public.request_regions set deleted_at = now()
where request_id = '5a200000-0000-0000-0000-000000000000';
insert into public.request_regions (org_id, request_id, province_id, district_id) values
  ('0a000000-0000-0000-0000-000000000000', '5a200000-0000-0000-0000-000000000000', 9034, 91002);
select is(app.process_match_jobs(), 1, 'region edits queue one job for the request');
select set_eq(
  $$ select property_id from public.matches
     where request_id = '5a200000-0000-0000-0000-000000000000' and invalid_at is null $$,
  $$ values ('7a500000-0000-0000-0000-000000000000'::uuid) $$,
  'after the region change only the Üsküdar property matches'
);

-- A paused request keeps its matches, all invalid
update public.requests set status = 'paused' where id = '5a200000-0000-0000-0000-000000000000';
select app.process_match_jobs();
select is(
  (select count(*) from public.matches
   where request_id = '5a200000-0000-0000-0000-000000000000' and invalid_at is null)::int,
  0,
  'a paused request has no valid match'
);
select is(
  (select count(*) from public.matches where request_id = '5a200000-0000-0000-0000-000000000000')::int,
  5,
  'invalid matches are kept with their history'
);

-- Office B: same wish, no cross-office matches; no region means anywhere
insert into public.requests (id, org_id, person_id, kind, transactions, budget_max) values
  ('5b100000-0000-0000-0000-000000000000', '0b000000-0000-0000-0000-000000000000',
   '9b100000-0000-0000-0000-000000000000', 'residential', '{sale}', 2500000);
select app.process_match_jobs();
select is(
  (select count(*) from public.matches where request_id = '5b100000-0000-0000-0000-000000000000')::int,
  0,
  'a request never matches another office''s properties'
);
insert into public.properties
  (id, org_id, agent_id, kind, transactions, price_sale, neighborhood_id) values
  ('7b100000-0000-0000-0000-000000000000', '0b000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000',
   'residential', '{sale}', 900000, 9100201);
select app.process_match_jobs();
select row_eq(
  $$ select score, tags from public.matches where request_id = '5b100000-0000-0000-0000-000000000000' $$,
  row(100::smallint, '{kind,transaction,budget}'::text[]),
  'criteria left open score full points without a tag'
);

select is(
  (select count(*) from cron.job where jobname = 'match-jobs' and schedule = '* * * * *')::int,
  1,
  'the queue is drained every minute'
);

select * from finish();
rollback;
