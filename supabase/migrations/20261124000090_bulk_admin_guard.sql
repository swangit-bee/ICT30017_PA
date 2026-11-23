-- Keep the existing M Coffee owner/admin authorization semantics for bulk review RPCs.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select auth.uid() is not null and exists (
    select 1 from public.employees e
    where e.auth_id = auth.uid()
      and lower(coalesce(e.role, '')) in ('admin', 'owner')
      and lower(coalesce(e.status, '')) in ('active', 'approved')
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
