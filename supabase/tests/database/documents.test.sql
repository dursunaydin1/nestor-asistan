-- Documents: only for people the agent can see, frozen once signed, counted against the plan's
-- monthly allowance, removed with an anonymised person. All data is synthetic and rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into public.plans (id, limits) values ('doc_test', '{"forms_per_month": 2}');
insert into auth.users (id, email) values
  ('dc000001-0000-0000-0000-000000000000', 'dc1@example.test'),
  ('dc000002-0000-0000-0000-000000000000', 'dc2@example.test');
insert into public.organizations (id, name, plan_id) values
  ('0dc00000-0000-0000-0000-000000000000', 'Office DC', 'doc_test');
insert into public.profiles (id, org_id, name, role) values
  ('dc000001-0000-0000-0000-000000000000', '0dc00000-0000-0000-0000-000000000000', 'DC 1', 'staff'),
  ('dc000002-0000-0000-0000-000000000000', '0dc00000-0000-0000-0000-000000000000', 'DC 2', 'staff');
insert into public.persons (id, org_id, owner_id, name) values
  ('dc0000a1-0000-0000-0000-000000000000', '0dc00000-0000-0000-0000-000000000000',
   'dc000001-0000-0000-0000-000000000000', 'Müşteri A'),
  ('dc0000a2-0000-0000-0000-000000000000', '0dc00000-0000-0000-0000-000000000000',
   'dc000002-0000-0000-0000-000000000000', 'Müşteri B');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"dc000001-0000-0000-0000-000000000000","role":"authenticated"}', true);

select lives_ok($$ insert into public.documents (id, kind, person_id, property_ids, content)
  values ('dd000001-0000-0000-0000-000000000000', 'viewing', 'dc0000a1-0000-0000-0000-000000000000',
          array['dd0000f1-0000-0000-0000-000000000000']::uuid[], '{"title": "x"}') $$,
  'an agent writes a document for their own customer');
select throws_ok($$ insert into public.documents (kind, person_id, property_ids, content)
  values ('viewing', 'dc0000a2-0000-0000-0000-000000000000',
          array['dd0000f1-0000-0000-0000-000000000000']::uuid[], '{}') $$,
  '42501', null, 'not for a colleague''s customer');
select throws_ok($$ insert into public.documents (kind, person_id, property_ids, content)
  values ('authorization', 'dc0000a1-0000-0000-0000-000000000000',
          array['dd0000f1-0000-0000-0000-000000000000', 'dd0000f2-0000-0000-0000-000000000000']::uuid[], '{}') $$,
  '23514', null, 'an authorisation covers one property');

-- Signing, then the document is frozen
select lives_ok($$ update public.documents
  set signature = 'data:image/png;base64,AAAA', signed_at = now()
  where id = 'dd000001-0000-0000-0000-000000000000' $$, 'the customer signs');
select throws_ok($$ update public.documents set content = '{"title": "y"}'
  where id = 'dd000001-0000-0000-0000-000000000000' $$,
  'P0001', 'document_signed', 'a signed document cannot be changed');
select throws_ok($$ update public.documents set signature = null, signed_at = null
  where id = 'dd000001-0000-0000-0000-000000000000' $$,
  'P0001', 'document_signed', 'nor unsigned');
select lives_ok($$ update public.documents set deleted_at = now()
  where id = 'dd000001-0000-0000-0000-000000000000' $$, 'it can go to the trash');
select throws_ok($$ insert into public.documents (kind, person_id, property_ids, content, signature)
  values ('viewing', 'dc0000a1-0000-0000-0000-000000000000',
          array['dd0000f1-0000-0000-0000-000000000000']::uuid[], '{}', 'data:image/png;base64,AA') $$,
  '23514', null, 'a signature needs its time');

-- Monthly allowance of 2: the deleted one still counts, a retried insert does not
select set_config('request.headers', '{"x-op-id":"dd0000e1-0000-0000-0000-000000000000"}', true);
select lives_ok($$ insert into public.documents (id, kind, person_id, property_ids, content)
  values ('dd000002-0000-0000-0000-000000000000', 'viewing', 'dc0000a1-0000-0000-0000-000000000000',
          array['dd0000f1-0000-0000-0000-000000000000']::uuid[], '{}') $$, 'the second this month');
select lives_ok($$ insert into public.documents (id, kind, person_id, property_ids, content)
  values ('dd000002-0000-0000-0000-000000000000', 'viewing', 'dc0000a1-0000-0000-0000-000000000000',
          array['dd0000f1-0000-0000-0000-000000000000']::uuid[], '{}') $$,
  'its retry is skipped without counting');
select set_config('request.headers', '', true);
select throws_ok($$ insert into public.documents (kind, person_id, property_ids, content)
  values ('viewing', 'dc0000a1-0000-0000-0000-000000000000',
          array['dd0000f1-0000-0000-0000-000000000000']::uuid[], '{}') $$,
  'P0001', 'plan_limit:forms_per_month', 'the third is over the plan');

-- A colleague does not see them
select set_config('request.jwt.claims', '{"sub":"dc000002-0000-0000-0000-000000000000","role":"authenticated"}', true);
select is((select count(*)::int from public.documents), 0, 'documents are private to their agent');
reset role;

select is((select forms_this_month from public.org_usage
           where org_id = '0dc00000-0000-0000-0000-000000000000'), 2, 'the office counter');

-- Anonymising the person removes their documents
update public.persons set anonymized_at = now(), name = '—'
where id = 'dc0000a1-0000-0000-0000-000000000000';
select is((select count(*)::int from public.documents
           where person_id = 'dc0000a1-0000-0000-0000-000000000000'), 0,
  'an anonymised person''s documents are removed');

select * from finish();
rollback;
