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

drop trigger if exists trg_assign_bulk_order_queue_number on public.bulk_orders;
create trigger trg_assign_bulk_order_queue_number
before insert or update of status, payment_status, paid_at
on public.bulk_orders
for each row
execute function public.assign_bulk_order_queue_number();

-- Add the queue number to the staff-only bulk-order RPC without changing its
-- signature, filters, payment checks, item data or authorization.
do $migration$
declare
  v_def text;
  v_anchor constant text := $anchor$'request_number',b.request_number,$anchor$;
begin
  select pg_get_functiondef('public.get_staff_bulk_orders_live(boolean)'::regprocedure)
    into v_def;
  if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
    raise exception 'Unexpected get_staff_bulk_orders_live definition; review before applying';
  end if;
  execute replace(
    v_def,
    v_anchor,
    v_anchor || $extra$'queue_number',b.queue_number,$extra$
  );
end
$migration$;
