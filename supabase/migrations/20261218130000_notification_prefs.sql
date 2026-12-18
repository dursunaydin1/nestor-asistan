-- FR-NOTIF-02: each user chooses how notifications reach them outside the app.
--   profiles.notification_prefs = {"push": bool, "email": bool, "muted": [kind, ...]}
-- In-app is always on. Push is on unless turned off, e-mail only when turned on, and a muted kind
-- goes in-app only. Quiet hours (Turkey time, where the offices are) move push and e-mail to the
-- end of the quiet window. The delivery worker sends rows whose send_at has come.

create function app.notification_channels(p_prefs jsonb, p_kind text) returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['in_app']
    || case when coalesce(p_prefs -> 'push', 'true'::jsonb) <> 'false'::jsonb
             and not coalesce(p_prefs -> 'muted' ? p_kind, false)
            then array['push'] else '{}' end
    || case when p_prefs -> 'email' = 'true'::jsonb
             and not coalesce(p_prefs -> 'muted' ? p_kind, false)
            then array['email'] else '{}' end
$$;

-- When a notification created at p_at may be pushed or e-mailed
create function app.notification_send_at(p_quiet_start time, p_quiet_end time, p_at timestamptz)
returns timestamptz
language plpgsql
immutable
set search_path = ''
as $$
declare
  local_at timestamp := p_at at time zone 'Europe/Istanbul';
  t time := local_at::time;
  quiet boolean;
  release timestamp;
begin
  if p_quiet_start is null or p_quiet_end is null or p_quiet_start = p_quiet_end then
    return p_at;
  end if;
  quiet := case when p_quiet_start < p_quiet_end
                then t >= p_quiet_start and t < p_quiet_end
                else t >= p_quiet_start or t < p_quiet_end end;
  if not quiet then
    return p_at;
  end if;
  release := local_at::date + p_quiet_end;
  if release <= local_at then
    release := release + interval '1 day';
  end if;
  return release at time zone 'Europe/Istanbul';
end;
$$;

create function app.route_notification() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient public.profiles;
begin
  select * into recipient from public.profiles where id = new.user_id and org_id = new.org_id;
  if recipient.id is null then
    return new;
  end if;
  new.channels := app.notification_channels(recipient.notification_prefs, new.kind);
  new.send_at := app.notification_send_at(recipient.quiet_start, recipient.quiet_end, new.created_at);
  return new;
end;
$$;

create trigger route before insert on public.notifications
  for each row execute function app.route_notification();

-- Only the known keys, with the right types (written by the client). Existing rows are cleaned
-- first and the check is validated: a check left NOT VALID still applies to every later update
-- of an old row, so one stray key would block set_member from changing that member.
update public.profiles
set notification_prefs = (
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from jsonb_each(notification_prefs) as e
  where (e.key in ('push', 'email') and jsonb_typeof(e.value) = 'boolean')
     or (e.key = 'muted' and jsonb_typeof(e.value) = 'array')
)
where notification_prefs - array['push', 'email', 'muted'] <> '{}'::jsonb
   or (notification_prefs ? 'push' and jsonb_typeof(notification_prefs -> 'push') <> 'boolean')
   or (notification_prefs ? 'email' and jsonb_typeof(notification_prefs -> 'email') <> 'boolean')
   or (notification_prefs ? 'muted' and jsonb_typeof(notification_prefs -> 'muted') <> 'array');

alter table public.profiles add constraint profiles_notification_prefs_shape check (
  (not notification_prefs ? 'push' or jsonb_typeof(notification_prefs -> 'push') = 'boolean')
  and (not notification_prefs ? 'email' or jsonb_typeof(notification_prefs -> 'email') = 'boolean')
  and (not notification_prefs ? 'muted' or jsonb_typeof(notification_prefs -> 'muted') = 'array')
  and notification_prefs - array['push', 'email', 'muted'] = '{}'::jsonb
);

revoke execute on function app.notification_channels(jsonb, text),
  app.notification_send_at(time, time, timestamptz), app.route_notification()
  from authenticated, service_role;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
