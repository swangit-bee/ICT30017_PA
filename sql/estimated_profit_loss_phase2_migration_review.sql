-- M Coffee Estimated Profit & Loss - Phase 2
-- REVIEW ONLY. Do not execute until the Supabase schema verification checklist
-- has been completed and the proposed create_customer_order change is approved.
--
-- Architecture:
--   public.menu             public menu data only
--   public.menu_costs       confidential product costs
--   public.order_item_costs confidential historical cost snapshots
--   public.operating_expenses manually entered business expenses
--
-- This migration intentionally does not alter create_customer_order.
--
-- Expense categories are intentionally controlled in the database:
--   Ingredients, Utilities, Rent, Staff Wages, Packaging, Marketing,
--   Maintenance, Other

begin;

-- =========================================================
-- Preflight verification
-- =========================================================
-- The repository contains order_items.menu_item_id as text, but does not
-- contain the complete deployed public.menu definition. Refuse to continue
-- unless the live schema matches the intended design.
do $$
declare
  v_menu_id_type text;
  v_order_item_menu_id_type text;
  v_menu_id_nullable text;
  v_unlinked_admins integer;
  v_duplicate_auth_ids integer;
begin
  select data_type
    into v_menu_id_type
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'menu'
     and column_name = 'id';

  select data_type
    into v_order_item_menu_id_type
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'order_items'
     and column_name = 'menu_item_id';

  select is_nullable
    into v_menu_id_nullable
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'menu'
     and column_name = 'id';

  if v_menu_id_type is null or v_order_item_menu_id_type is null then
    raise exception
      'Preflight failed: public.menu.id and public.order_items.menu_item_id must both exist';
  end if;

  if v_menu_id_type <> 'text' or v_order_item_menu_id_type <> 'text' then
    raise exception
      'Preflight failed: expected public.menu.id and public.order_items.menu_item_id to be text; menu=% order_items=%',
      v_menu_id_type, v_order_item_menu_id_type;
  end if;

  if v_menu_id_nullable <> 'NO' then
    raise exception 'Preflight failed: public.menu.id must be NOT NULL';
  end if;

  if not exists (
    select 1
      from pg_constraint c
      join pg_attribute a
        on a.attrelid = c.conrelid
       and a.attnum = c.conkey[1]
     where c.conrelid = 'public.menu'::regclass
       and c.contype in ('p', 'u')
       and cardinality(c.conkey) = 1
       and a.attname = 'id'
  ) and not exists (
    select 1
      from pg_index i
      join pg_attribute a
        on a.attrelid = i.indrelid
       and a.attnum = i.indkey[0]
     where i.indrelid = 'public.menu'::regclass
       and i.indisunique
       and i.indisvalid
       and i.indnatts = 1
       and i.indpred is null
       and a.attname = 'id'
  ) then
    raise exception
      'Preflight failed: public.menu.id must have a single-column primary key, unique constraint, or valid unique index';
  end if;

  if not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'order_items'
       and column_name = 'id'
       and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'order_items'
       and column_name = 'order_id'
       and data_type = 'bigint'
  ) then
    raise exception
      'Preflight failed: public.order_items.id uuid and order_id bigint are required';
  end if;

  if not exists (
    select 1
      from pg_constraint c
      join pg_attribute a
        on a.attrelid = c.conrelid
       and a.attnum = c.conkey[1]
     where c.conrelid = 'public.order_items'::regclass
       and c.contype in ('p', 'u')
       and cardinality(c.conkey) = 1
       and a.attname = 'id'
  ) and not exists (
    select 1
      from pg_index i
      join pg_attribute a
        on a.attrelid = i.indrelid
       and a.attnum = i.indkey[0]
     where i.indrelid = 'public.order_items'::regclass
       and i.indisunique
       and i.indisvalid
       and i.indnatts = 1
       and i.indpred is null
       and a.attname = 'id'
  ) then
    raise exception
      'Preflight failed: public.order_items.id must have a single-column primary key, unique constraint, or valid unique index';
  end if;

  if not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'employees'
       and column_name = 'id'
       and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'employees'
       and column_name = 'auth_id'
       and data_type = 'uuid'
  ) or not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'employees'
       and column_name = 'role'
  ) then
    raise exception
      'Preflight failed: employees.id uuid, employees.auth_id uuid, and employees.role are required';
  end if;

  select count(*)::integer
    into v_unlinked_admins
    from public.employees
   where lower(coalesce(role::text, '')) = 'admin'
     and auth_id is null;

  if v_unlinked_admins > 0 then
    raise exception
      'Preflight failed: % admin employee record(s) have no auth_id; link admins to Supabase Auth before enabling finance access',
      v_unlinked_admins;
  end if;

  select count(*)::integer
    into v_duplicate_auth_ids
    from (
      select auth_id
        from public.employees
       where auth_id is not null
       group by auth_id
      having count(*) > 1
    ) duplicate_auth_ids;

  if v_duplicate_auth_ids > 0 then
    raise exception
      'Preflight failed: % duplicate non-null employees.auth_id value(s) exist',
      v_duplicate_auth_ids;
  end if;

  if to_regclass('public.menu_costs') is not null then
    raise exception
      'Preflight failed: public.menu_costs already exists; inspect it manually instead of reusing it';
  end if;

  if to_regclass('public.operating_expenses') is not null then
    raise exception
      'Preflight failed: public.operating_expenses already exists; inspect it manually instead of reusing it';
  end if;

  if to_regclass('public.order_item_costs') is not null then
    raise exception
      'Preflight failed: public.order_item_costs already exists; inspect it manually instead of reusing it';
  end if;

  if not exists (
    select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = 'set_updated_at'
       and p.pronargs = 0
       and p.prorettype = 'pg_catalog.trigger'::regtype
       and p.prokind = 'f'
  ) then
    raise exception
      'Preflight failed: public.set_updated_at() with no arguments and trigger return type is required by financial table triggers';
  end if;
end;
$$;

-- =========================================================
-- Confidential financial authorization helper
-- =========================================================
-- This helper deliberately does not use the frontend ADMIN_EMAIL value,
-- employee email matching, or employees.id. An admin must be linked to
-- auth.uid() through employees.auth_id.
-- role::text safely supports the repository's text role and a deployed enum
-- role without weakening the exact admin-value comparison.
create or replace function public.is_finance_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
      from public.employees e
     where e.auth_id = auth.uid()
      and lower(coalesce(e.role::text, '')) = 'admin'
  );
$$;

revoke all on function public.is_finance_admin() from public, anon;
grant execute on function public.is_finance_admin() to authenticated;

-- =========================================================
-- Historical order-item cost snapshot
-- =========================================================
-- Keep confidential historical costs outside public.order_items. Existing
-- order_items remain unchanged, and existing staff/admin order projections
-- cannot expose this table unless a future privileged query explicitly joins it.
create table public.order_item_costs (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null,
  cost_price numeric(10,2) not null check (cost_price >= 0),
  created_at timestamptz not null default now(),
  constraint order_item_costs_order_item_id_unique unique (order_item_id),
  constraint order_item_costs_order_item_fk
    foreign key (order_item_id) references public.order_items(id) on delete cascade
);

alter table public.order_item_costs enable row level security;

create policy order_item_costs_admin_select
on public.order_item_costs
for select
to authenticated
using (public.is_finance_admin());

create policy order_item_costs_admin_insert
on public.order_item_costs
for insert
to authenticated
with check (public.is_finance_admin());

create policy order_item_costs_admin_update
on public.order_item_costs
for update
to authenticated
using (public.is_finance_admin())
with check (public.is_finance_admin());

create policy order_item_costs_admin_delete
on public.order_item_costs
for delete
to authenticated
using (public.is_finance_admin());

revoke all on table public.order_item_costs from anon, public;
grant select, insert, update, delete on table public.order_item_costs to authenticated;

-- =========================================================
-- Confidential menu costs
-- =========================================================
create table public.menu_costs (
  id uuid primary key default gen_random_uuid(),
  menu_item_id text not null,
  cost_price numeric(10,2) not null check (cost_price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_costs_menu_item_id_unique unique (menu_item_id),
  constraint menu_costs_menu_item_fk
    foreign key (menu_item_id) references public.menu(id) on delete restrict
);

drop trigger if exists trg_menu_costs_set_updated_at on public.menu_costs;
create trigger trg_menu_costs_set_updated_at
before update on public.menu_costs
for each row execute function public.set_updated_at();

alter table public.menu_costs enable row level security;

drop policy if exists menu_costs_admin_select on public.menu_costs;
drop policy if exists menu_costs_admin_insert on public.menu_costs;
drop policy if exists menu_costs_admin_update on public.menu_costs;
drop policy if exists menu_costs_admin_delete on public.menu_costs;

create policy menu_costs_admin_select
on public.menu_costs
for select
to authenticated
using (public.is_finance_admin());

create policy menu_costs_admin_insert
on public.menu_costs
for insert
to authenticated
with check (public.is_finance_admin());

create policy menu_costs_admin_update
on public.menu_costs
for update
to authenticated
using (public.is_finance_admin())
with check (public.is_finance_admin());

create policy menu_costs_admin_delete
on public.menu_costs
for delete
to authenticated
using (public.is_finance_admin());

revoke all on table public.menu_costs from anon, public;
grant select, insert, update, delete on table public.menu_costs to authenticated;

-- =========================================================
-- Operating expenses
-- =========================================================
create table public.operating_expenses (
  id uuid primary key default gen_random_uuid(),
  expense_name text not null,
  category text not null,
  amount numeric(10,2) not null check (amount > 0),
  expense_date date not null default current_date,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.operating_expenses'::regclass
       and conname = 'operating_expenses_category_allowed'
  ) then
    alter table public.operating_expenses
      add constraint operating_expenses_category_allowed
      check (category in (
        'Ingredients',
        'Utilities',
        'Rent',
        'Staff Wages',
        'Packaging',
        'Marketing',
        'Maintenance',
        'Other'
      ));
  end if;
end;
$$;

create index if not exists idx_operating_expenses_expense_date
  on public.operating_expenses(expense_date desc);

create index if not exists idx_operating_expenses_category_date
  on public.operating_expenses(category, expense_date desc);

drop trigger if exists trg_operating_expenses_set_updated_at on public.operating_expenses;
create trigger trg_operating_expenses_set_updated_at
before update on public.operating_expenses
for each row execute function public.set_updated_at();

alter table public.operating_expenses enable row level security;

drop policy if exists operating_expenses_admin_select on public.operating_expenses;
drop policy if exists operating_expenses_admin_insert on public.operating_expenses;
drop policy if exists operating_expenses_admin_update on public.operating_expenses;
drop policy if exists operating_expenses_admin_delete on public.operating_expenses;

create policy operating_expenses_admin_select
on public.operating_expenses
for select
to authenticated
using (public.is_finance_admin());

create policy operating_expenses_admin_insert
on public.operating_expenses
for insert
to authenticated
with check (public.is_finance_admin());

create policy operating_expenses_admin_update
on public.operating_expenses
for update
to authenticated
using (public.is_finance_admin())
with check (public.is_finance_admin());

create policy operating_expenses_admin_delete
on public.operating_expenses
for delete
to authenticated
using (public.is_finance_admin());

revoke all on table public.operating_expenses from anon, public;
grant select, insert, update, delete on table public.operating_expenses to authenticated;

commit;

-- =========================================================
-- Proposed create_customer_order modification (not executable here)
-- =========================================================
-- The current RPC accepts name and price from browser JSON and does not
-- populate order_items.menu_item_id. The approved follow-up should:
--
-- 1. Require each item to contain a menu_item_id and quantity/options.
-- 2. Lock and retrieve public.menu by id.
-- 3. Reject missing or unavailable menu items.
-- 4. Resolve the authoritative selling price from the selected menu pricing:
--      price_hot, price_cold, or price_blended according to options.temperature.
--    For products with a single price, use the deployed menu schema's
--    documented fallback. Do not guess this fallback before verification.
-- 5. Retrieve menu_costs.cost_price by the same menu_item_id.
-- 6. Calculate line totals, subtotal, tax, and total from server-side prices.
-- 7. Insert order_items.menu_item_id, then insert the returned order item id
--    and the server-resolved cost into order_item_costs in the same transaction.
-- 8. Preserve options, queued status, and order_status_history.
-- 9. Never accept cost_price from browser JSON.
--
-- Because the deployed menu schema and the exact hot/cold/blended pricing
-- rules are not fully represented in this repository, this RPC change must
-- be written only after the Supabase Dashboard verification checklist below.
--
-- Missing menu_costs handling must be explicit in that RPC:
--   * reject the new order with a clear "cost not configured" error, or
--   * create the order with a NULL cost snapshot and mark costing incomplete.
-- The recommended P&L policy is rejection, because silently treating NULL as
-- zero would overstate profit. In either case, today's menu_costs value must
-- never be used to backfill or recalculate existing order_items.

-- =========================================================
-- Rollback SQL (execute separately, only if approved)
-- =========================================================
-- begin;
-- drop table if exists public.operating_expenses;
-- drop table if exists public.menu_costs;
-- drop table if exists public.order_item_costs;
-- drop function if exists public.is_finance_admin();
-- commit;
--
-- Rollback consequences:
--   * dropping operating_expenses permanently deletes every recorded expense;
--   * dropping menu_costs permanently deletes every configured product cost;
--   * dropping order_item_costs permanently deletes every historical cost snapshot;
--   * any P&L results depending on those records become unreproducible;
--   * this does not restore or alter existing orders, order totals, or status.
--
-- Safe development rollback:
--   1. Export menu_costs, operating_expenses, and order_item_costs.
--   2. Disable the future P&L UI/RPC consumers.
--   3. Prefer retaining the tables and revoking application access while
--      investigating. Drop only in a disposable development project.
--   4. Never run this destructive rollback in production without a backup and
--      explicit approval.
