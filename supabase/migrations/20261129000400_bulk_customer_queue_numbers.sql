-- Stable customer-visible queue numbers for approved and paid bulk orders.
-- This customer-facing migration deliberately leaves staff RPC changes to the staff role stage.
-- Assign a stable bulk queue number once an order is both approved and paid.
-- Existing eligible orders receive numbers in payment/creation order; normal orders are untouched.
create sequence if not exists public.bulk_order_queue_number_seq;

alter table public.bulk_orders
  add column if not exists queue_number text;

with ranked as (
  select id, row_number() over (
    order by paid_at nulls last, created_at, request_number
  ) as rn
  from public.bulk_orders
  where status = 'approved'
    and payment_status = 'paid'
    and paid_at is not null
    and queue_number is null
)
update public.bulk_orders b
set queue_number = 'BQ-' || lpad(r.rn::text, 3, '0')
from ranked r
where b.id = r.id;

select setval(
  'public.bulk_order_queue_number_seq',
  coalesce((select max(nullif(regexp_replace(queue_number, '^BQ-', ''), '')::bigint)
            from public.bulk_orders
            where queue_number ~ '^BQ-[0-9]+$'), 0) + 1,
  false
);

create unique index if not exists bulk_orders_queue_number_uidx
  on public.bulk_orders(queue_number)
  where queue_number is not null;

create or replace function public.assign_bulk_order_queue_number()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  if new.status = 'approved'
     and new.payment_status = 'paid'
     and new.paid_at is not null
     and new.queue_number is null then
    new.queue_number := 'BQ-' || lpad(nextval('public.bulk_order_queue_number_seq')::text, 3, '0');
  end if;
  return new;
end;
$fn$;

revoke all on function public.assign_bulk_order_queue_number() from public, anon, authenticated;
grant execute on function public.assign_bulk_order_queue_number() to service_role;

drop trigger if exists trg_assign_bulk_order_queue_number on public.bulk_orders;
create trigger trg_assign_bulk_order_queue_number
before insert or update of status, payment_status, paid_at
on public.bulk_orders
for each row
execute function public.assign_bulk_order_queue_number();

-- Expose the assigned queue number only through the existing reference + tracking-token RPC.
create or replace function public.get_bulk_order_status(
  p_request_number text,
  p_tracking_token text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_result jsonb;
begin
  if p_request_number is null or p_tracking_token is null then return null; end if;
  select jsonb_build_object(
    'request_number',b.request_number,
    'queue_number',b.queue_number,
    'customer_name',b.customer_name,
    'pickup_date',b.pickup_date,
    'pickup_time',b.pickup_time,
    'estimated_total',b.estimated_total,
    'status',b.status,
    'payment_status',b.payment_status,
    'preparation_status',public.bulk_preparation_current(b.id),
    'paid_at',b.paid_at,
    'rejection_reason',b.rejection_reason,
    'items',coalesce((
      select jsonb_agg(jsonb_build_object(
        'name',i.menu_item_name,'quantity',i.quantity,
        'price',i.unit_price,'line_total',i.line_total,'options',i.options
      ) order by i.created_at)
      from public.bulk_order_items i where i.bulk_order_id=b.id
    ),'[]'::jsonb)
  ) into v_result
  from public.bulk_orders b
  where b.request_number=p_request_number
    and b.tracking_token=p_tracking_token;
  return v_result;
end;
$$;
