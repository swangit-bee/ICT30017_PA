-- Final staff workflow: scheduled preparation window + audited early starts + persistent bulk checklist.
-- This migration is additive and does not alter checkout, payment verification, admin approval or normal order transitions.

create table if not exists public.scheduled_order_start_overrides (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders(id) on delete cascade,
  staff_id uuid not null,
  pickup_time timestamptz not null,
  started_at timestamptz not null default clock_timestamp(),
  minutes_early integer not null check (minutes_early > 0),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists idx_scheduled_order_start_overrides_order
  on public.scheduled_order_start_overrides(order_id, started_at desc);
alter table public.scheduled_order_start_overrides enable row level security;
revoke all on public.scheduled_order_start_overrides from public, anon, authenticated;

create or replace function public.set_scheduled_order_preparing(
  p_order_id bigint,
  p_expected_current_status public.order_status,
  p_allow_early_override boolean default false
)
returns table(id bigint, status public.order_status, updated_at timestamptz)
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $fn$
declare
  v_pickup timestamptz;
  v_status public.order_status;
  v_paid text;
  v_now timestamptz := clock_timestamp();
  v_early_minutes integer;
begin
  if auth.uid() is null or not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to prepare scheduled orders' using errcode='42501';
  end if;

  select o.pickup_time, o.status, o.payment_status
    into v_pickup, v_status, v_paid
  from public.orders o
  where o.id=p_order_id and (lower(coalesce(o.pickup_mode,''))='schedule' or o.pickup_time is not null)
  for update;

  if not found then raise exception 'Scheduled order not found'; end if;
  if v_status is distinct from p_expected_current_status then
    raise exception 'Order status changed. Refresh and retry.' using errcode='40001';
  end if;
  if v_status <> 'queued' then raise exception 'Only queued scheduled orders can start preparation'; end if;
  if v_paid <> 'paid' then raise exception 'This order is not paid'; end if;
  if v_pickup is null then raise exception 'Scheduled pickup time is missing'; end if;

  if v_now < v_pickup - interval '30 minutes' then
    if not coalesce(p_allow_early_override,false) then
      raise exception 'Preparation opens 30 minutes before pickup. Confirm an early-start override to continue.' using errcode='22023';
    end if;
    v_early_minutes := greatest(1, ceil(extract(epoch from ((v_pickup - interval '30 minutes') - v_now))/60)::integer);
  else
    v_early_minutes := 0;
  end if;

  perform set_config('app.staff_scheduled_override', case when v_early_minutes > 0 then 'on' else 'off' end, true);

  return query
    select * from public.set_order_status(
      p_order_id, 'preparing',
      case when v_early_minutes > 0 then 'Early preparation override confirmed ('||v_early_minutes||' minutes early)' else 'Scheduled preparation window opened' end,
      p_expected_current_status
    );

  if v_early_minutes > 0 then
    insert into public.scheduled_order_start_overrides(order_id,staff_id,pickup_time,started_at,minutes_early)
    values(p_order_id,auth.uid(),v_pickup,v_now,v_early_minutes);
  end if;
end;
$fn$;
revoke all on function public.set_scheduled_order_preparing(bigint,public.order_status,boolean) from public, anon;
grant execute on function public.set_scheduled_order_preparing(bigint,public.order_status,boolean) to authenticated;

-- Persistent item checklist. One row per bulk order item; progress survives refresh/login.
create table if not exists public.bulk_order_item_checklist (
  bulk_order_item_id uuid primary key references public.bulk_order_items(id) on delete cascade,
  bulk_order_id uuid not null references public.bulk_orders(id) on delete cascade,
  is_checked boolean not null default false,
  checked_by uuid,
  checked_at timestamptz,
  updated_at timestamptz not null default clock_timestamp()
);
create index if not exists idx_bulk_order_item_checklist_order
  on public.bulk_order_item_checklist(bulk_order_id);
alter table public.bulk_order_item_checklist enable row level security;
revoke all on public.bulk_order_item_checklist from public, anon, authenticated;

create or replace function public.set_staff_bulk_item_checked(
  p_request_number text,
  p_bulk_order_item_id uuid,
  p_is_checked boolean
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, auth
as $fn$
declare v_bulk_id uuid; v_item_id uuid;
begin
  if auth.uid() is null or not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to update bulk preparation checklist' using errcode='42501';
  end if;
  select b.id, i.id into v_bulk_id, v_item_id
  from public.bulk_orders b
  join public.bulk_order_items i on i.bulk_order_id=b.id
  where b.request_number=p_request_number and i.id=p_bulk_order_item_id
    and public.bulk_preparation_eligible(b.id)
    and public.bulk_preparation_current(b.id) in ('scheduled','preparing');
  if v_item_id is null then raise exception 'Eligible bulk order item not found'; end if;

  insert into public.bulk_order_item_checklist(bulk_order_item_id,bulk_order_id,is_checked,checked_by,checked_at,updated_at)
  values(v_item_id,v_bulk_id,coalesce(p_is_checked,false),
    case when p_is_checked then auth.uid() else null end,
    case when p_is_checked then clock_timestamp() else null end,clock_timestamp())
  on conflict (bulk_order_item_id) do update
    set is_checked=excluded.is_checked, checked_by=excluded.checked_by,
        checked_at=excluded.checked_at, updated_at=clock_timestamp();
  return jsonb_build_object('item_id',v_item_id,'is_checked',coalesce(p_is_checked,false));
end;
$fn$;
revoke all on function public.set_staff_bulk_item_checked(text,uuid,boolean) from public, anon, authenticated;
grant execute on function public.set_staff_bulk_item_checked(text,uuid,boolean) to authenticated;

-- Add item identifiers and persisted checklist state to the existing staff-only RPC payload.
do $migration$
declare v_def text;
    v_anchor constant text := $anchor$'name',i.menu_item_name,'quantity',i.quantity,'options',i.options$anchor$;
    v_replacement constant text := $replacement$'id',i.id,'name',i.menu_item_name,'quantity',i.quantity,'options',i.options,
      'checklist_checked',coalesce((select c.is_checked from public.bulk_order_item_checklist c where c.bulk_order_item_id=i.id),false)$replacement$;
begin
  select pg_get_functiondef('public.get_staff_bulk_orders_live(boolean)'::regprocedure) into v_def;
  if position(v_anchor in v_def)=0 then
    raise exception 'Unexpected get_staff_bulk_orders_live definition; review migration before applying';
  end if;
  execute replace(v_def,v_anchor,v_replacement);
end
$migration$;


-- Enforce the scheduled preparation window even if a client calls set_order_status directly.
-- The dedicated wrapper sets this transaction-local flag only after staff confirmation.
do $guard$
declare v_def text;
    v_anchor constant text := $anchor$  -- Start the normal-order preparation countdown in the same transaction$anchor$;
    v_guard constant text := $replacement$  if v_previous = 'queued' and p_status = 'preparing'
     and (lower(coalesce((select o.pickup_mode from public.orders o where o.id=p_order_id),''))='schedule'
          or (select o.pickup_time from public.orders o where o.id=p_order_id) is not null) then
    if now() < (select o.pickup_time from public.orders o where o.id=p_order_id) - interval '30 minutes'
       and coalesce(current_setting('app.staff_scheduled_override',true),'off') <> 'on' then
      raise exception 'Scheduled preparation opens 30 minutes before pickup' using errcode='22023';
    end if;
  end if;

  -- Start the normal-order preparation countdown in the same transaction$replacement$;
begin
  select pg_get_functiondef('public.set_order_status(bigint,public.order_status,text,public.order_status)'::regprocedure) into v_def;
  if position(v_anchor in v_def)=0 then
    raise exception 'Unexpected set_order_status definition; review scheduled guard patch';
  end if;
  v_def := replace(v_def,v_anchor,v_guard);
  v_def := replace(v_def,
    $case$when v_previous = 'queued' and p_status = 'preparing'
          then now() + make_interval(mins => coalesce(o.estimated_minutes, 5))$case$,
    $newcase$when v_previous = 'queued' and p_status = 'preparing'
          and not (lower(coalesce(o.pickup_mode,''))='schedule' or o.pickup_time is not null)
          then now() + make_interval(mins => coalesce(o.estimated_minutes, 5))$newcase$);
  execute v_def;
end
$guard$;
