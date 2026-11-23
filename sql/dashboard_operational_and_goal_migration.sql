-- Dashboard decoupling, shared sales goal, and role-based operational access
-- Apply after the existing admin portal completion/workflow migrations.
begin;

alter table public.employees add column if not exists dashboard_access boolean not null default false;

create table if not exists public.store_settings (
  setting_key text primary key,
  setting_value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.store_settings enable row level security;
revoke all on public.store_settings from public, anon, authenticated;
insert into public.store_settings(setting_key,setting_value)
values ('daily_sales_goal', jsonb_build_object('goal',1500))
on conflict(setting_key) do nothing;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path=pg_catalog,public
as $$
  select exists(
    select 1 from public.employees e
    where (e.auth_id=auth.uid() or lower(coalesce(e.email,''))=lower(coalesce(auth.jwt()->>'email','')) or e.id::text=auth.uid()::text)
      and lower(coalesce(e.role,'')) in ('admin','owner')
      and lower(coalesce(e.status,'active')) in ('active','approved')
  );
$$;

create or replace function public.get_dashboard_access()
returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public
as $$
declare
  v_employee public.employees%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  select e.* into v_employee
  from public.employees e
  where e.auth_id=auth.uid()
     or lower(coalesce(e.email,''))=lower(coalesce(auth.jwt()->>'email',''))
     or e.id::text=auth.uid()::text
  order by case when e.auth_id=auth.uid() then 0 else 1 end
  limit 1;
  if v_employee.id is null
     or lower(coalesce(v_employee.status,'active')) not in ('active','approved') then
    raise exception 'No active employee profile is linked to this account' using errcode='42501';
  end if;
  return jsonb_build_object(
    'employee_id',v_employee.id,
    'name',v_employee.name,
    'role',lower(coalesce(v_employee.role,'')),
    'dashboard_access',coalesce(v_employee.dashboard_access,false)
  );
end;
$$;

create or replace function public.get_dashboard_sales_goal()
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public as $$
begin
  if not public.is_admin() then raise exception 'Only active administrators can view the sales goal' using errcode='42501'; end if;
  return coalesce((select setting_value from public.store_settings where setting_key='daily_sales_goal'),jsonb_build_object('goal',1500));
end;
$$;

create or replace function public.save_dashboard_sales_goal(p_goal numeric)
returns void language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if not public.is_admin() then raise exception 'Only active administrators can update the sales goal' using errcode='42501'; end if;
  if p_goal is null or p_goal<100 or p_goal>1000000 then raise exception 'Sales goal must be between RM100 and RM1,000,000'; end if;
  insert into public.store_settings(setting_key,setting_value,updated_at,updated_by)
  values('daily_sales_goal',jsonb_build_object('goal',round(p_goal,2)),now(),auth.uid())
  on conflict(setting_key) do update set setting_value=excluded.setting_value,updated_at=now(),updated_by=auth.uid();
end;
$$;

create or replace function public.get_dashboard_operational_summary()
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public as $$
declare
  v_start timestamptz := ((now() at time zone 'Asia/Kuching')::date::timestamp at time zone 'Asia/Kuching');
  v_end timestamptz := (((now() at time zone 'Asia/Kuching')::date+1)::timestamp at time zone 'Asia/Kuching');
  v_role text; v_dashboard_access boolean; v_counts jsonb; v_oldest integer; v_sold_out integer;
begin
  select lower(coalesce(e.role,'')),coalesce(e.dashboard_access,false)
  into v_role,v_dashboard_access from public.employees e
  where (e.auth_id=auth.uid() or lower(coalesce(e.email,''))=lower(coalesce(auth.jwt()->>'email','')) or e.id::text=auth.uid()::text)
    and lower(coalesce(e.status,'active')) in ('active','approved')
  order by case when e.auth_id=auth.uid() then 0 else 1 end limit 1;
  if v_role is null or not (v_role='admin' or v_dashboard_access) then
    raise exception 'Dashboard access is not enabled for this account' using errcode='42501';
  end if;
  select jsonb_build_object(
    'queued',count(*) filter(where o.status='queued'),
    'preparing',count(*) filter(where o.status='preparing'),
    'ready',count(*) filter(where o.status='ready')
  ) into v_counts
  from public.orders o where o.created_at>=v_start and o.created_at<v_end and o.status in ('queued','preparing','ready');
  select greatest(floor(extract(epoch from(now()-min(o.created_at)))/60),0)::integer into v_oldest
  from public.orders o where o.created_at>=v_start and o.created_at<v_end and o.status in ('queued','preparing','ready');
  select count(*)::integer into v_sold_out from public.menu m where coalesce(m.available,false)=false;
  return jsonb_build_object(
    'status_counts',coalesce(v_counts,'{"queued":0,"preparing":0,"ready":0}'::jsonb),
    'oldest_wait_minutes',v_oldest,'sold_out_count',coalesce(v_sold_out,0),'report_timezone','Asia/Kuching'
  );
end;
$$;

create or replace function public.get_dashboard_hourly_revenue(p_start_date timestamptz,p_end_date timestamptz)
returns table(hour integer,label text,revenue numeric,orders integer)
language plpgsql stable security definer
set search_path=pg_catalog,public as $$
begin
  if not public.is_admin() then raise exception 'Only active administrators can view revenue analytics' using errcode='42501'; end if;
  if p_start_date is null or p_end_date is null or p_end_date<=p_start_date then raise exception 'A valid reporting period is required'; end if;
  return query
  with hours as (select generate_series(0,23)::integer as hour_value),
  totals as (
    select extract(hour from(o.created_at at time zone 'Asia/Kuching'))::integer as hour_value,
      coalesce(sum(o.subtotal),0)::numeric(12,2) as revenue,count(*)::integer as orders
    from public.orders o where o.status='completed' and o.created_at>=p_start_date and o.created_at<p_end_date
    group by extract(hour from(o.created_at at time zone 'Asia/Kuching'))::integer
  )
  select h.hour_value,to_char(make_time(h.hour_value,0,0),'FMHH12 AM'),
    coalesce(t.revenue,0)::numeric,coalesce(t.orders,0)::integer
  from hours h left join totals t using(hour_value) order by h.hour_value;
end;
$$;

revoke all on function public.get_dashboard_access() from public,anon;
grant execute on function public.get_dashboard_access() to authenticated;
revoke all on function public.get_dashboard_sales_goal() from public,anon;
revoke all on function public.save_dashboard_sales_goal(numeric) from public,anon;
revoke all on function public.get_dashboard_operational_summary() from public,anon;
revoke all on function public.get_dashboard_hourly_revenue(timestamptz,timestamptz) from public,anon;
grant execute on function public.get_dashboard_sales_goal() to authenticated;
grant execute on function public.save_dashboard_sales_goal(numeric) to authenticated;
grant execute on function public.get_dashboard_operational_summary() to authenticated;
grant execute on function public.get_dashboard_hourly_revenue(timestamptz,timestamptz) to authenticated;

commit;
notify pgrst,'reload schema';
