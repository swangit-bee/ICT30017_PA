-- Bulk preparation is separate from normal orders, admin approval and payment.
-- No existing order is rewritten. Approved, verified paid bulk orders are
-- implicitly Scheduled until staff records the first preparation transition.
create table if not exists public.bulk_order_preparation_history (
  bulk_order_id uuid not null references public.bulk_orders(id),
  preparation_status text not null check (preparation_status in ('preparing','ready','completed')),
  changed_at timestamptz not null default clock_timestamp(),
  changed_by uuid not null,
  primary key (bulk_order_id, preparation_status)
);
alter table public.bulk_order_preparation_history enable row level security;
revoke all on public.bulk_order_preparation_history from public, anon, authenticated;
-- Internal helpers are callable only by their owner; staff cannot inspect payment ledgers.
create or replace function public.bulk_preparation_eligible(p_bulk_order_id uuid)
returns boolean language sql stable security invoker
set search_path = pg_catalog, public
as $fn$
  select exists (
    select 1 from public.bulk_orders b
    join public.bulk_payment_attempts a on a.bulk_order_id=b.id
    where b.id=p_bulk_order_id and b.status='approved' and b.payment_status='paid'
      and b.paid_at is not null and a.status='paid'
      and a.bill_code=b.payment_bill_code and a.amount=b.estimated_total
      and a.gateway_reference=b.payment_reference
      and a.gateway_payload->>'transaction_status'='1'
  );
$fn$;
revoke all on function public.bulk_preparation_eligible(uuid) from public, anon, authenticated, service_role;

create or replace function public.bulk_preparation_current(p_bulk_order_id uuid)
returns text language sql stable security invoker
set search_path = pg_catalog, public
as $fn$
  select coalesce((
    select h.preparation_status from public.bulk_order_preparation_history h
    where h.bulk_order_id=p_bulk_order_id
    order by case h.preparation_status when 'completed' then 3 when 'ready' then 2 else 1 end desc
    limit 1
  ),'scheduled');
$fn$;
revoke all on function public.bulk_preparation_current(uuid) from public, anon, authenticated, service_role;

create or replace function public.get_staff_bulk_orders_live(p_completed boolean default false)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $fn$
declare v_result jsonb;
begin
  if auth.uid() is null or not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to view bulk orders' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'request_number',b.request_number,'queue_number',b.queue_number,
    'customer_name',b.customer_name,'customer_email',b.customer_email,'customer_phone',b.customer_phone,
    'pickup_date',b.pickup_date,'pickup_time',b.pickup_time,
    'total_cups',b.total_cups,'estimated_total',b.estimated_total,
    'payment_status',b.payment_status,'preparation_status',s.current_status,
    'completed_at',c.changed_at,
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'name',i.menu_item_name,'quantity',i.quantity,'options',i.options
    ) order by i.created_at,i.id) from public.bulk_order_items i where i.bulk_order_id=b.id),'[]'::jsonb)
  ) order by case when p_completed then c.changed_at end desc nulls last,b.pickup_date,b.pickup_time,b.request_number),'[]'::jsonb)
  into v_result
  from public.bulk_orders b
  cross join lateral (select public.bulk_preparation_current(b.id) as current_status) s
  left join public.bulk_order_preparation_history c on c.bulk_order_id=b.id and c.preparation_status='completed'
  where public.bulk_preparation_eligible(b.id)
    and (s.current_status='completed')=coalesce(p_completed,false);
  return v_result;
end;
$fn$;
revoke all on function public.get_staff_bulk_orders_live(boolean) from public, anon, authenticated;
grant execute on function public.get_staff_bulk_orders_live(boolean) to authenticated;

create or replace function public.set_staff_bulk_order_status(p_request_number text,p_expected_status text,p_status text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $fn$
declare v_id uuid; v_current text; v_changed timestamptz;
begin
  if auth.uid() is null or not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to manage bulk orders' using errcode='42501';
  end if;
  select b.id into v_id from public.bulk_orders b where b.request_number=p_request_number for update;
  if not found or not public.bulk_preparation_eligible(v_id) then
    raise exception 'Bulk order must be approved and have a verified successful payment';
  end if;
  v_current:=public.bulk_preparation_current(v_id);
  if p_expected_status is distinct from v_current then
    raise exception 'Bulk order status changed. Refresh and retry.' using errcode='40001';
  end if;
  if p_status is null or not ((v_current='scheduled' and p_status='preparing')
    or (v_current='preparing' and p_status='ready')
    or (v_current='ready' and p_status='completed')) then
    raise exception 'Invalid bulk preparation status transition' using errcode='22023';
  end if;
  insert into public.bulk_order_preparation_history(bulk_order_id,preparation_status,changed_by)
  values(v_id,p_status,auth.uid()) returning changed_at into v_changed;
  return jsonb_build_object('request_number',p_request_number,'preparation_status',p_status,'changed_at',v_changed);
end;
$fn$;
revoke all on function public.set_staff_bulk_order_status(text,text,text) from public, anon, authenticated;
grant execute on function public.set_staff_bulk_order_status(text,text,text) to authenticated;

-- Expose the current bulk preparation state through the existing token-protected customer RPC.
-- This is idempotent and leaves payment fields and token checks untouched.
do $migration$
declare
  v_def text;
  v_anchor constant text := $anchor$'payment_status',b.payment_status,$anchor$;
  v_extra constant text := $extra$'preparation_status',case when public.bulk_preparation_eligible(b.id) then public.bulk_preparation_current(b.id) else null end,$extra$;
begin
  select pg_get_functiondef('public.get_bulk_order_status(text,text)'::regprocedure) into v_def;
  if position('preparation_status' in v_def)=0 then
    if length(v_def)-length(replace(v_def,v_anchor,'')) <> length(v_anchor) then
      raise exception 'Unexpected customer bulk status definition; review before applying';
    end if;
    execute replace(v_def,v_anchor,v_anchor || v_extra);
  end if;
end
$migration$;
