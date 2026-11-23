-- Active-admin predicate used by bulk-order review RPCs.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.employees e
    where e.auth_id = auth.uid()
      and lower(coalesce(e.role, '')) = 'admin'
      and lower(coalesce(e.status, '')) = 'active'
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
