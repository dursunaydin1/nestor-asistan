-- Documents: a viewing record (yer gösterme belgesi) signed by the customer, and a listing
-- authorisation (yetki sözleşmesi) signed by the owner. The app fills the text from its records
-- and keeps a snapshot in `content`, so a document stays as it was signed even when the records
-- change later. Once signed the document cannot be edited, only moved to the trash.
-- The office's plan sets how many documents may be created per month (plans.limits.forms_per_month;
-- counted in org_usage.forms_month / forms_this_month, Turkey time).

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default app.current_org_id()
    references public.organizations (id) on delete cascade,
  owner_id uuid not null default auth.uid(),
  kind text not null check (kind in ('viewing', 'authorization')),
  -- The customer (viewing) or the property owner (authorisation)
  person_id uuid not null,
  property_ids uuid[] not null
    check (cardinality(property_ids) between 1 and 20),
  content jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) <= 100000),
  -- PNG of the signature drawn on the screen
  signature text
    check (signature like 'data:image/png;base64,%' and char_length(signature) <= 400000),
  signed_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz,
  unique (org_id, id),
  foreign key (org_id, person_id) references public.persons (org_id, id) on delete cascade,
  foreign key (org_id, owner_id) references public.profiles (org_id, id),
  check ((signature is null) = (signed_at is null)),
  check (kind <> 'authorization' or cardinality(property_ids) = 1)
);

create index documents_person_idx on public.documents (org_id, person_id);
create index documents_org_updated_idx on public.documents (org_id, updated_at, id);

create trigger touch before insert or update on public.documents
  for each row execute function app.touch_row();
create trigger guard_restore before update of deleted_at on public.documents
  for each row execute function app.guard_restore();
create trigger guard_anonymized before insert on public.documents
  for each row execute function app.guard_anonymized_parent();

-- A signed document keeps its text and signature; only the trash flag may change
create function app.guard_signed_document() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.signed_at is not null and (
    new.kind is distinct from old.kind
    or new.person_id is distinct from old.person_id
    or new.property_ids is distinct from old.property_ids
    or new.content is distinct from old.content
    or new.signature is distinct from old.signature
    or new.signed_at is distinct from old.signed_at
    or new.owner_id is distinct from old.owner_id
  ) then
    raise exception 'document_signed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger guard_signed before update on public.documents
  for each row execute function app.guard_signed_document();

-- Monthly allowance: counted when a document is created, not given back when it is deleted
create function app.count_document() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cap integer := app.plan_limit(new.org_id, 'forms_per_month');
  this_month date := date_trunc('month', now() at time zone 'Europe/Istanbul')::date;
  used integer;
begin
  insert into public.org_usage (org_id) values (new.org_id) on conflict (org_id) do nothing;
  select case when u.forms_month = this_month then u.forms_this_month else 0 end
    into used
  from public.org_usage u
  where u.org_id = new.org_id
  for update;
  if cap is not null and used >= cap then
    raise exception 'plan_limit:forms_per_month' using errcode = 'P0001';
  end if;
  update public.org_usage
  set forms_month = this_month, forms_this_month = used + 1, updated_at = now()
  where org_id = new.org_id;
  return new;
end;
$$;
create trigger count_document before insert on public.documents
  for each row execute function app.count_document();

-- An anonymised person's documents go with their personal data (FR-PER-06)
create function app.drop_anonymized_documents() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.documents where person_id = new.id and org_id = new.org_id;
  return null;
end;
$$;
create trigger drop_documents after update of anonymized_at on public.persons
  for each row when (new.anonymized_at is not null and old.anonymized_at is null)
  execute function app.drop_anonymized_documents();

-- Trash older than 30 days, like the other records (nightly_cleanup handles those)
create function app.purge_documents(p_now timestamptz default now()) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.documents where deleted_at < p_now - interval '30 days';
  get diagnostics removed = row_count;
  return removed;
end;
$$;
select cron.schedule('documents-cleanup', '20 1 * * *', $$select app.purge_documents()$$);

alter table public.documents enable row level security;
revoke all on public.documents from anon, authenticated;
grant select, insert, update on public.documents to authenticated;

create policy documents_select on public.documents
  for select to authenticated
  using (
    org_id = (select app.current_org_id())
    and (owner_id = (select auth.uid()) or (select app.is_admin()))
  );
create policy documents_insert on public.documents
  for insert to authenticated
  with check (
    org_id = (select app.current_org_id())
    and (select app.org_is_writable())
    and owner_id = (select auth.uid())
    -- The person must be one the agent can see
    and exists (select 1 from public.persons p where p.id = person_id and p.org_id = org_id)
  );
create policy documents_update on public.documents
  for update to authenticated
  using (
    org_id = (select app.current_org_id())
    and (select app.org_is_writable())
    and (owner_id = (select auth.uid()) or (select app.is_admin()))
  )
  with check (
    org_id = (select app.current_org_id())
    and (owner_id = (select auth.uid()) or (select app.is_admin()))
  );

revoke execute on all functions in schema app from public, anon;
