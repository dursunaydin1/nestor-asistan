-- M10 (FR-PUB): a property's public page. The agent (or an admin) shares a property and gets an
-- unguessable code; /p/<code> shows the listing to anyone, without signing in. The page never
-- shows the address, coordinates, office number, owner or anything in property_private.

create table public.qr_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null,
  -- 64 random bits; the public URL carries only this
  code text not null unique check (code ~ '^[0-9a-f]{16}$'),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  foreign key (org_id, property_id) references public.properties (org_id, id) on delete cascade
);
-- One open link per property
create unique index qr_links_open_idx on public.qr_links (property_id) where revoked_at is null;

revoke all on public.qr_links from anon, authenticated;
alter table public.qr_links enable row level security;
-- The office sees which of its properties are shared; links change only through the functions
grant select on public.qr_links to authenticated;
create policy qr_links_select on public.qr_links
  for select to authenticated
  using (org_id = (select app.current_org_id()));

-- The open link of a property, made on first use
create function public.share_property(p_property_id uuid) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  link text;
begin
  if not app.can_edit_property(p_property_id) or not app.org_is_writable() then
    raise exception 'only the agent or an admin can share' using errcode = '42501';
  end if;
  select code into link from public.qr_links
  where property_id = p_property_id and revoked_at is null;
  if link is null then
    insert into public.qr_links (org_id, property_id, code, created_by)
    values (app.current_org_id(), p_property_id,
            encode(extensions.gen_random_bytes(8), 'hex'), auth.uid())
    on conflict (property_id) where revoked_at is null do nothing
    returning code into link;
    -- A concurrent call made it first
    if link is null then
      select code into link from public.qr_links
      where property_id = p_property_id and revoked_at is null;
    end if;
  end if;
  return link;
end;
$$;

-- Stops the public page; printed QR codes then lead nowhere, and a new share makes a new code
create function public.unshare_property(p_property_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.can_edit_property(p_property_id) or not app.org_is_writable() then
    raise exception 'only the agent or an admin can unshare' using errcode = '42501';
  end if;
  update public.qr_links set revoked_at = now()
  where property_id = p_property_id and revoked_at is null;
end;
$$;

-- What the public page shows; null for an unknown or closed link, or a listing no longer on
-- offer (sold, archived, deleted) or of a suspended office
create function public.public_property(p_code text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'title', p.title,
    'description', p.description,
    'kind', p.kind,
    'transactions', to_jsonb(p.transactions),
    'price_sale', p.price_sale,
    'price_rent', p.price_rent,
    'price_transfer', p.price_transfer,
    'rooms', p.rooms,
    'area_gross', p.area_gross,
    'area_net', p.area_net,
    'floor', p.floor,
    'details', coalesce((
      select jsonb_object_agg(d.key, d.value)
      from jsonb_each(p.details) d
      where d.key = any (array[
        'subtype', 'bathrooms', 'balcony', 'furnished', 'in_complex', 'facade', 'building_age',
        'floors_total', 'heating', 'parking', 'elevator', 'dues_monthly', 'deed',
        'credit_eligible', 'ceiling_height_m', 'frontage_m', 'zoning', 'floor_area_ratio',
        'height_limit_m', 'shared_deed', 'road_access', 'water', 'electricity'
      ])
    ), '{}'::jsonb),
    'province', pr.name,
    'district', di.name,
    'neighborhood', ne.name,
    'office', o.name,
    'agent', ag.name,
    'agent_phone', ag.phone_e164,
    'photo_count', (
      select count(*) from public.property_media m
      where m.property_id = p.id and m.kind = 'photo' and m.deleted_at is null
    )
  )
  from public.qr_links l
  join public.properties p on p.id = l.property_id
  join public.organizations o on o.id = p.org_id
  join public.profiles ag on ag.id = p.agent_id
  left join public.provinces pr on pr.id = p.province_id
  left join public.districts di on di.id = p.district_id
  left join public.neighborhoods ne on ne.id = p.neighborhood_id
  where l.code = p_code
    and l.revoked_at is null
    and p.status = 'active' and p.deleted_at is null
    and o.status = 'active'
$$;

-- A media row may only point into its own property's folder ({org}/properties/{id}/{kind}/),
-- so nothing signed for a property's page can be another property's or office's file
alter table public.property_media add constraint property_media_own_path check (
  starts_with(storage_path, org_id::text || '/properties/' || property_id::text || '/' || kind || '/')
  and strpos(storage_path, '..') = 0
);

-- Storage paths of the page's photos, for the public-photos edge function only: it turns them
-- into short-lived links, so photos stay in the private bucket and stop with the page
create function public.public_property_photos(p_code text) returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.storage_path order by m.sort_order, m.created_at), '{}')
  from public.qr_links l
  join public.properties p on p.id = l.property_id
  join public.organizations o on o.id = p.org_id
  join public.property_media m on m.property_id = p.id
  where l.code = p_code
    and l.revoked_at is null
    and p.status = 'active' and p.deleted_at is null
    and o.status = 'active'
    and m.kind = 'photo' and m.deleted_at is null
    -- Only files in this property's own photo folder, whatever a row claims
    and starts_with(m.storage_path, p.org_id::text || '/properties/' || p.id::text || '/photo/')
    and strpos(m.storage_path, '..') = 0
$$;

revoke all on function
  public.share_property(uuid), public.unshare_property(uuid), public.public_property(text),
  public.public_property_photos(text)
  from public, anon, authenticated;
grant execute on function public.share_property(uuid), public.unshare_property(uuid)
  to authenticated;
grant execute on function public.public_property(text) to anon, authenticated;
grant execute on function public.public_property_photos(text) to service_role;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
