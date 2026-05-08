-- menu_rls_policies.sql
-- Enforces:
-- 1) Admin: full CRUD on menu
-- 2) Staff: can update only available (+ updated_at)
-- 3) Customer: read-only

begin;

-- Keep schema aligned with current app payload
alter table public.menu
  add column if not exists price_blended numeric;

alter table public.menu enable row level security;

-- Helper functions for role checks via public.employees(id uuid, role text)
create or replace function public.is_admin()
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from public.employees e
    where e.id = auth.uid()
      and e.role = 'admin'
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from public.employees e
    where e.id = auth.uid()
      and e.role = 'staff'
  );
$$;

-- Drop old policies so this script is idempotent
drop policy if exists menu_select_anon on public.menu;
drop policy if exists menu_select_authenticated on public.menu;
drop policy if exists menu_insert_admin on public.menu;
drop policy if exists menu_update_admin on public.menu;
drop policy if exists menu_update_staff on public.menu;
drop policy if exists menu_delete_admin on public.menu;

-- Read policies
create policy menu_select_anon
on public.menu
for select
to anon
using (true);

create policy menu_select_authenticated
on public.menu
for select
to authenticated
using (true);

-- Admin CRUD policies
create policy menu_insert_admin
on public.menu
for insert
to authenticated
with check (public.is_admin());

create policy menu_update_admin
on public.menu
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy menu_delete_admin
on public.menu
for delete
to authenticated
using (public.is_admin());

-- Staff update policy (row-level)
create policy menu_update_staff
on public.menu
for update
to authenticated
using (public.is_staff())
with check (public.is_staff());

-- Staff can only change `available` and `updated_at`.
-- Any other field change is blocked.
create or replace function public.enforce_staff_menu_update_fields()
returns trigger
language plpgsql
as $$
declare
  old_sans_allowed jsonb;
  new_sans_allowed jsonb;
begin
  if public.is_staff() then
    old_sans_allowed := to_jsonb(old) - 'available' - 'updated_at';
    new_sans_allowed := to_jsonb(new) - 'available' - 'updated_at';

    if old_sans_allowed is distinct from new_sans_allowed then
      raise exception 'Staff can update only available and updated_at on menu';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_staff_menu_update_fields on public.menu;
create trigger trg_enforce_staff_menu_update_fields
before update on public.menu
for each row
execute function public.enforce_staff_menu_update_fields();

commit;
