-- Staff Management, operational access, and invitation hardening.
-- Apply after the existing employee/dashboard migrations.
begin;

alter table public.employees
  add column if not exists dashboard_access boolean not null default false,
  add column if not exists last_setup_email_sent_at timestamptz;

-- Normalize legacy role/status values and contact details before enforcing uniqueness.
update public.employees
set role = lower(btrim(role))
where role is not null and role is distinct from lower(btrim(role));

update public.employees
set status = case lower(btrim(status))
  when 'approved' then 'active'
  when 'pending' then 'invited'
  else lower(btrim(status))
end
where status is not null and status is distinct from case lower(btrim(status))
  when 'approved' then 'active'
  when 'pending' then 'invited'
  else lower(btrim(status))
end;

update public.employees
set email = lower(btrim(email))
where email is not null and email is distinct from lower(btrim(email));

update public.employees
set phone_number = nullif(regexp_replace(btrim(phone_number), '[[:space:]().-]', '', 'g'), '')
where phone_number is not null;

update public.employees
set dashboard_access = false
where lower(coalesce(role,'')) <> 'staff'
   or lower(coalesce(status,'')) not in ('active','approved','invited');

create unique index if not exists employees_email_normalized_uidx
  on public.employees (lower(btrim(email)))
  where email is not null and btrim(email) <> '';

-- The authenticated admin UI needs to read these values; all mutations remain
-- behind the admin-staff Edge Function using the service role.
grant select(dashboard_access,last_setup_email_sent_at) on public.employees to authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path=pg_catalog,public,auth
as $$
  select auth.uid() is not null and exists (
    select 1 from public.employees e
    where e.auth_id = auth.uid()
      and lower(coalesce(e.role,'')) in ('admin','owner')
      and lower(coalesce(e.status,'')) in ('active','approved')
  );
$$;

create or replace function public.is_order_admin()
returns boolean
language sql
stable
security definer
set search_path=pg_catalog,public,auth
as $$
  select public.is_admin();
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path=pg_catalog,public,auth
as $$
  select auth.uid() is not null and exists (
    select 1 from public.employees e
    where e.auth_id = auth.uid()
      and lower(coalesce(e.role,'')) = 'staff'
      and lower(coalesce(e.status,'')) in ('active','approved')
      and coalesce(e.dashboard_access,false) = true
  );
$$;

create or replace function public.get_dashboard_access()
returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_employee public.employees%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;

  select e.* into v_employee
  from public.employees e
  where e.auth_id = auth.uid()
  limit 1;

  if v_employee.id is null
     or lower(coalesce(v_employee.status,'')) not in ('active','approved')
     or lower(coalesce(v_employee.role,'')) not in ('owner','admin','staff') then
    raise exception 'No active employee profile is linked to this account' using errcode='42501';
  end if;

  return jsonb_build_object(
    'employee_id',v_employee.id,
    'name',v_employee.name,
    'role',lower(v_employee.role),
    'dashboard_access',coalesce(v_employee.dashboard_access,false)
  );
end;
$$;

-- An invited Admin or Staff becomes active only after completing password setup.
-- Staff dashboard access is the preference set by the Owner/Admin in Staff Management.
create or replace function public.complete_staff_password_setup()
returns void
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;

  update public.employees
  set status='active',
      dashboard_access=case when lower(role)='staff' then coalesce(dashboard_access,false) else false end,
      password_setup_required=false,
      updated_at=now()
  where auth_id=auth.uid()
    and lower(role) in ('staff','admin')
    and lower(coalesce(status,''))='invited';

  if not found then
    raise exception 'No invited staff or administrator profile found for this account' using errcode='42501';
  end if;
end;
$$;

-- Staff operational summary: Owners/Admins always qualify; Staff need active
-- status plus dashboard_access=true.
create or replace function public.get_dashboard_operational_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_start timestamptz := ((now() at time zone 'Asia/Kuching')::date::timestamp at time zone 'Asia/Kuching');
  v_end timestamptz := (((now() at time zone 'Asia/Kuching')::date+1)::timestamp at time zone 'Asia/Kuching');
  v_role text;
  v_dashboard_access boolean;
  v_counts jsonb;
  v_oldest integer;
  v_sold_out integer;
begin
  select lower(coalesce(e.role,'')),coalesce(e.dashboard_access,false)
  into v_role,v_dashboard_access
  from public.employees e
  where e.auth_id=auth.uid()
    and lower(coalesce(e.status,'')) in ('active','approved')
  limit 1;

  if v_role is null
     or not (v_role in ('admin','owner') or (v_role='staff' and v_dashboard_access)) then
    raise exception 'Dashboard access is not enabled for this account' using errcode='42501';
  end if;

  select jsonb_build_object(
    'queued',count(*) filter(where o.status='queued'),
    'preparing',count(*) filter(where o.status='preparing'),
    'ready',count(*) filter(where o.status='ready')
  ) into v_counts
  from public.orders o
  where o.created_at>=v_start and o.created_at<v_end
    and o.status in ('queued','preparing','ready');

  select greatest(floor(extract(epoch from(now()-min(o.created_at)))/60),0)::integer
  into v_oldest
  from public.orders o
  where o.created_at>=v_start and o.created_at<v_end
    and o.status in ('queued','preparing','ready');

  select count(*)::integer into v_sold_out
  from public.menu m where coalesce(m.available,false)=false;

  return jsonb_build_object(
    'status_counts',coalesce(v_counts,'{"queued":0,"preparing":0,"ready":0}'::jsonb),
    'oldest_wait_minutes',v_oldest,
    'sold_out_count',coalesce(v_sold_out,0),
    'report_timezone','Asia/Kuching'
  );
end;
$$;

-- Legacy three-argument workflow: Staff can only move orders forward.
create or replace function public.set_order_status(
  p_order_id bigint,
  p_status public.order_status,
  p_note text default null
)
returns table(id bigint,status public.order_status,updated_at timestamptz)
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_previous public.order_status;
  v_payment_status text;
  v_is_admin boolean := public.is_order_admin();
begin
  if not (v_is_admin or public.is_staff()) then
    raise exception 'Not authorized to update orders' using errcode='42501';
  end if;

  select o.status,o.payment_status into v_previous,v_payment_status
  from public.orders o where o.id=p_order_id for update;
  if not found then raise exception 'Order not found'; end if;

  if p_status=v_previous then
    return query select o.id,o.status,o.updated_at from public.orders o where o.id=p_order_id;
    return;
  end if;

  if v_payment_status is distinct from 'paid' then
    raise exception 'This order is not paid. It cannot enter the kitchen workflow.' using errcode='23514';
  end if;

  if not (
    (v_previous='queued' and p_status='preparing')
    or (v_previous='preparing' and p_status='ready')
    or (v_previous='ready' and p_status='completed')
    or (v_is_admin and v_previous in ('queued','preparing','ready') and p_status='cancelled')
  ) then
    raise exception 'Invalid order status transition: % to %',v_previous,p_status using errcode='22023';
  end if;

  update public.orders o
  set status=p_status,updated_by=auth.uid(),updated_at=now()
  where o.id=p_order_id;

  insert into public.order_status_history(order_id,status,note,changed_by)
  values(p_order_id,p_status,coalesce(nullif(btrim(p_note),''),'Status changed'),auth.uid());

  return query select o.id,o.status,o.updated_at from public.orders o where o.id=p_order_id;
end;
$$;

-- Current four-argument workflow with optimistic concurrency and payment guard.
-- The deployed overload currently has defaults on trailing arguments; drop it so
-- the four-argument RPC requires the expected status and cannot shadow the 3-arg call.
drop function if exists public.set_order_status(bigint,public.order_status,text,public.order_status);

create or replace function public.set_order_status(
  p_order_id bigint,
  p_status public.order_status,
  p_note text,
  p_expected_current_status public.order_status
)
returns table(id bigint,status public.order_status,updated_at timestamptz)
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_previous public.order_status;
  v_payment_status text;
  v_is_admin boolean := public.is_order_admin();
  v_staff_allowed boolean;
begin
  select exists(
    select 1 from public.employees e
    where e.auth_id=auth.uid()
      and lower(coalesce(e.role,''))='staff'
      and lower(coalesce(e.status,'')) in ('active','approved')
      and coalesce(e.dashboard_access,false)=true
  ) into v_staff_allowed;

  if not (v_is_admin or v_staff_allowed) then
    raise exception 'Not authorized to update orders' using errcode='42501';
  end if;
  if p_expected_current_status is null then
    raise exception 'Refresh this order and retry: expected current status is required' using errcode='22023';
  end if;
  if p_status='cancelled' then
    if not v_is_admin then raise exception 'Only Owner/Admin can cancel orders' using errcode='42501'; end if;
    if nullif(btrim(p_note),'') is null then
      raise exception 'A cancellation reason is required' using errcode='22023';
    end if;
  end if;

  select o.status,o.payment_status into v_previous,v_payment_status
  from public.orders o where o.id=p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_previous is distinct from p_expected_current_status then
    raise exception 'Order status changed from % to %. Refresh the order before trying again.',
      p_expected_current_status,v_previous using errcode='40001';
  end if;
  if p_status=v_previous then
    return query select o.id,o.status,o.updated_at from public.orders o where o.id=p_order_id;
    return;
  end if;
  if v_payment_status is distinct from 'paid' then
    raise exception 'This order is not paid. It cannot enter the kitchen workflow.' using errcode='23514';
  end if;
  if not (
    (v_previous='queued' and p_status='preparing')
    or (v_previous='preparing' and p_status='ready')
    or (v_previous='ready' and p_status='completed')
    or (v_is_admin and v_previous in ('queued','preparing','ready') and p_status='cancelled')
  ) then
    raise exception 'Invalid order status transition: % to %',v_previous,p_status using errcode='22023';
  end if;

  update public.orders o
  set status=p_status,updated_by=auth.uid(),updated_at=now()
  where o.id=p_order_id;
  insert into public.order_status_history(order_id,status,note,changed_by)
  values(p_order_id,p_status,coalesce(nullif(btrim(p_note),''),'Status changed'),auth.uid());

  return query select o.id,o.status,o.updated_at from public.orders o where o.id=p_order_id;
end;
$$;

revoke all on function public.is_admin() from public,anon;
revoke all on function public.is_order_admin() from public,anon;
revoke all on function public.is_staff() from public,anon;
revoke all on function public.get_dashboard_access() from public,anon;
revoke all on function public.complete_staff_password_setup() from public,anon;
revoke all on function public.get_dashboard_operational_summary() from public,anon;
revoke all on function public.set_order_estimated_minutes(bigint,integer) from public,anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_order_admin() to authenticated;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.set_order_estimated_minutes(bigint,integer) to authenticated;
revoke all on function public.set_order_status(bigint,public.order_status,text) from public,anon;
revoke all on function public.set_order_status(bigint,public.order_status,text,public.order_status) from public,anon;

grant execute on function public.get_dashboard_access() to authenticated;
grant execute on function public.complete_staff_password_setup() to authenticated;
grant execute on function public.get_dashboard_operational_summary() to authenticated;
grant execute on function public.set_order_status(bigint,public.order_status,text) to authenticated;
grant execute on function public.set_order_status(bigint,public.order_status,text,public.order_status) to authenticated;

commit;
notify pgrst,'reload schema';
