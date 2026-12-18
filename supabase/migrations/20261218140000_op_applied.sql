-- Sync: a retried write that comes back with no row is either one the server already applied
-- (its op id was claimed) or one the server refused (RLS, a suspended office). The client asks
-- here before dropping the edit, so a refusal stays visible instead of being counted as sent.

create function public.op_applied(p_op_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from app.applied_ops a
    where a.op_id = p_op_id and a.user_id = auth.uid()
  )
$$;

revoke execute on function public.op_applied(uuid) from public, anon;
grant execute on function public.op_applied(uuid) to authenticated;

-- Platform-wide defaults grant EXECUTE on new functions to anon (see 20261113140100)
revoke execute on all functions in schema app from public, anon;
