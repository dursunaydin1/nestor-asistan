-- M2: office sign-up, invitations, member administration and plan limits (FR-AUTH-01..04,
-- PRD §7.16). Clients never insert profiles or invitations directly; these functions do, after
-- checking the caller. All are security definer with an empty search_path.

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

-- Plan limit for the caller's office; null = unlimited
create function app.plan_limit(p_org_id uuid, p_key text) returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (pl.limits ->> p_key)::integer
  from public.organizations o
  join public.plans pl on pl.id = o.plan_id
  where o.id = p_org_id
$$;

create function app.sha256_hex(p_value text) returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(p_value, 'UTF8'), 'sha256'), 'hex')
$$;

-- Active members plus open invitations, so invites cannot overshoot the plan
create function app.seats_used(p_org_id uuid) returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.profiles p where p.org_id = p_org_id and p.is_active)::integer
    + (select count(*) from public.invitations i
       where i.org_id = p_org_id and i.used_at is null and i.revoked_at is null
         and i.expires_at > now())::integer
$$;

-- ---------------------------------------------------------------------------------------------
-- FR-AUTH-01: a signed-in user without an office opens one and becomes its admin
-- ---------------------------------------------------------------------------------------------

create function public.create_office(p_office_name text, p_user_name text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  new_org uuid;
begin
  if caller is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles p where p.id = caller) then
    raise exception 'already a member of an office' using errcode = '23505';
  end if;

  insert into public.organizations (name) values (btrim(p_office_name)) returning id into new_org;
  insert into public.profiles (id, org_id, name, role, terms_accepted_at)
  values (caller, new_org, btrim(p_user_name), 'admin', now());
  return new_org;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- FR-AUTH-03: invitations. The token is returned once; only its hash is stored (rule 2).
-- ---------------------------------------------------------------------------------------------

create function public.create_invitation(p_email text, p_role text default 'staff') returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid := app.current_org_id();
  address text := lower(btrim(p_email));
  max_users integer;
  token text := encode(extensions.gen_random_bytes(24), 'hex');
  invite_id uuid;
begin
  if org is null or not app.is_admin() then
    raise exception 'only an admin can invite' using errcode = '42501';
  end if;
  if not app.org_is_writable() then
    raise exception 'office is read-only' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.profiles p join auth.users u on u.id = p.id
    where p.org_id = org and lower(u.email) = address
  ) then
    raise exception 'already a member' using errcode = '23505';
  end if;

  -- A new invitation replaces an open one to the same address
  update public.invitations set revoked_at = now()
  where org_id = org and email = address and used_at is null and revoked_at is null;

  max_users := app.plan_limit(org, 'max_users');
  if max_users is not null and app.seats_used(org) >= max_users then
    raise exception 'plan_limit:max_users' using errcode = 'P0001';
  end if;

  insert into public.invitations (org_id, email, role, invited_by)
  values (org, address, p_role, auth.uid())
  returning id into invite_id;
  insert into public.invitation_tokens (invitation_id, org_id, token_hash)
  values (invite_id, org, app.sha256_hex(token));

  return jsonb_build_object('invitation_id', invite_id, 'token', token);
end;
$$;

create function public.revoke_invitation(p_invitation_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_admin() or not app.org_is_writable() then
    raise exception 'only an admin can revoke' using errcode = '42501';
  end if;
  update public.invitations set revoked_at = now()
  where id = p_invitation_id and org_id = app.current_org_id()
    and used_at is null and revoked_at is null;
  if not found then
    raise exception 'invitation not open' using errcode = 'P0002';
  end if;
end;
$$;

-- What the invite screen shows before the user commits; nothing but the office name
create function public.peek_invitation(p_token text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('office_name', o.name, 'email', i.email)
  from public.invitation_tokens t
  join public.invitations i on i.id = t.invitation_id
  join public.organizations o on o.id = i.org_id
  where t.token_hash = app.sha256_hex(p_token)
    and i.used_at is null and i.revoked_at is null and i.expires_at > now()
    and auth.uid() is not null
$$;

create function public.accept_invitation(p_token text, p_user_name text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  caller_email text := lower(auth.jwt() ->> 'email');
  invite public.invitations;
begin
  if caller is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles p where p.id = caller) then
    raise exception 'already a member of an office' using errcode = '23505';
  end if;

  select i.* into invite
  from public.invitation_tokens t
  join public.invitations i on i.id = t.invitation_id
  where t.token_hash = app.sha256_hex(p_token)
  for update of i;

  if invite.id is null or invite.used_at is not null or invite.revoked_at is not null
    or invite.expires_at <= now() then
    raise exception 'invitation not valid' using errcode = 'P0002';
  end if;
  -- The link is bound to the invited address, so a forwarded link is useless
  if invite.email is distinct from caller_email then
    raise exception 'invitation is for another address' using errcode = '42501';
  end if;

  update public.invitations set used_at = now() where id = invite.id;
  insert into public.profiles (id, org_id, name, role, terms_accepted_at)
  values (caller, invite.org_id, btrim(p_user_name), invite.role, now());
  return invite.org_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- FR-AUTH-04: admins change roles and deactivate members; an office never loses its last admin
-- ---------------------------------------------------------------------------------------------

create function public.set_member(p_user_id uuid, p_role text, p_is_active boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid := app.current_org_id();
  target public.profiles;
  max_users integer;
begin
  if org is null or not app.is_admin() or not app.org_is_writable() then
    raise exception 'only an admin can change members' using errcode = '42501';
  end if;
  select * into target from public.profiles where id = p_user_id and org_id = org for update;
  if target.id is null then
    raise exception 'member not found' using errcode = 'P0002';
  end if;
  if p_role not in ('admin', 'staff') then
    raise exception 'invalid role' using errcode = '22023';
  end if;

  if target.role = 'admin' and target.is_active and (p_role <> 'admin' or not p_is_active)
    and not exists (
      select 1 from public.profiles p
      where p.org_id = org and p.role = 'admin' and p.is_active and p.id <> p_user_id
    ) then
    raise exception 'last_admin' using errcode = 'P0001';
  end if;

  if p_is_active and not target.is_active then
    max_users := app.plan_limit(org, 'max_users');
    if max_users is not null and app.seats_used(org) >= max_users then
      raise exception 'plan_limit:max_users' using errcode = 'P0001';
    end if;
  end if;

  update public.profiles set role = p_role, is_active = p_is_active where id = p_user_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- PRD §7.16: plan limits on properties and requests, with live counters in org_usage
-- ---------------------------------------------------------------------------------------------

create function app.refresh_usage(p_org_id uuid) returns void
language sql
security definer
set search_path = ''
as $$
  update public.org_usage u set
    property_count = (select count(*) from public.properties p
                      where p.org_id = p_org_id and p.deleted_at is null),
    request_count = (select count(*) from public.requests r
                     where r.org_id = p_org_id and r.deleted_at is null),
    user_count = (select count(*) from public.profiles pr
                  where pr.org_id = p_org_id and pr.is_active),
    updated_at = now()
  where u.org_id = p_org_id
$$;

-- Before insert, or before a restore from the trash: the new live row must fit the plan
create function app.enforce_plan_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  limit_key text := tg_argv[0];
  max_rows integer := app.plan_limit(new.org_id, limit_key);
  live integer;
begin
  if max_rows is null or new.deleted_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.deleted_at is null then
    return new;
  end if;
  -- Serialise concurrent inserts of one office so two devices cannot both take the last slot
  perform pg_advisory_xact_lock(hashtextextended(new.org_id::text || limit_key, 0));
  execute format('select count(*) from %I.%I where org_id = $1 and deleted_at is null', tg_table_schema, tg_table_name)
    into live using new.org_id;
  if live >= max_rows then
    raise exception 'plan_limit:%', limit_key using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger enforce_plan_limit before insert or update of deleted_at on public.properties
  for each row execute function app.enforce_plan_limit('max_properties');
create trigger enforce_plan_limit before insert or update of deleted_at on public.requests
  for each row execute function app.enforce_plan_limit('max_requests');

create function app.usage_changed() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.refresh_usage(coalesce(new.org_id, old.org_id));
  return null;
end;
$$;
create trigger usage_changed after insert or delete or update of deleted_at on public.properties
  for each row execute function app.usage_changed();
create trigger usage_changed after insert or delete or update of deleted_at on public.requests
  for each row execute function app.usage_changed();
create trigger usage_changed after insert or delete or update of is_active on public.profiles
  for each row execute function app.usage_changed();

-- ---------------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------------

revoke all on function
  public.create_office(text, text),
  public.create_invitation(text, text),
  public.revoke_invitation(uuid),
  public.peek_invitation(text),
  public.accept_invitation(text, text),
  public.set_member(uuid, text, boolean)
  from public, anon;
grant execute on function
  public.create_office(text, text),
  public.create_invitation(text, text),
  public.revoke_invitation(uuid),
  public.peek_invitation(text),
  public.accept_invitation(text, text),
  public.set_member(uuid, text, boolean)
  to authenticated;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
