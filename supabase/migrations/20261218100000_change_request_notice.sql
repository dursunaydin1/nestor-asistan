-- FR-PROP-13: a colleague's change request reaches the listing's agent as a notification.
-- The payload names the property and the request only; the note stays in the request row,
-- where the select policy decides who may read it.

create function app.notify_change_request() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (org_id, user_id, kind, payload)
  select new.org_id, p.agent_id, 'change_request',
         jsonb_build_object('property_id', p.id, 'change_request_id', new.id,
                            'requested_by', new.requested_by)
  from public.properties p
  join public.profiles pr on pr.org_id = p.org_id and pr.id = p.agent_id and pr.is_active
  where p.org_id = new.org_id and p.id = new.property_id
    and p.agent_id <> new.requested_by;
  return null;
end;
$$;

create trigger notify_agent after insert on public.property_change_requests
  for each row execute function app.notify_change_request();

revoke execute on function app.notify_change_request() from authenticated, service_role;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
