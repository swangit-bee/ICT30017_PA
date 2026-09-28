-- Create employees table and recommended RLS policies
-- Run this in the Supabase SQL editor (do NOT expose service_role key in client code)

create table if not exists public.employees (
  id uuid default gen_random_uuid() primary key,
  auth_id uuid unique,
  name text not null,
  phone text,
  role text not null default 'staff',
  status text not null default 'active',
  must_change_password boolean not null default true,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_employees_auth_id on public.employees(auth_id);
create index if not exists idx_employees_role on public.employees(role);
create index if not exists idx_employees_status on public.employees(status);

-- Enable RLS
alter table public.employees enable row level security;

-- Allow users to select their own employee row
create policy "staff_select_own" on public.employees
  for select
  using (auth.uid() = auth_id);

-- Prevent staff from inserting/updating/deleting other rows
create policy "staff_insert_own" on public.employees
  for insert
  using (false);

create policy "staff_update_own" on public.employees
  for update
  using (false);

create policy "staff_delete_own" on public.employees
  for delete
  using (false);

-- Admin-only (use JWT claim 'role'='admin' in your auth provider) OR perform admin
-- actions via the server that uses the service_role key.
create policy "admins_all" on public.employees
  for all
  using (current_setting('jwt.claims.role', true) = 'admin');

-- Notes:
-- 1) Avoid referencing the employees table inside policy expressions (no SELECTs inside USING/WITH CHECK).
-- 2) If you don't have JWT role claims, keep RLS restrictive and perform admin actions using
--    the Supabase service_role key from a trusted server.
