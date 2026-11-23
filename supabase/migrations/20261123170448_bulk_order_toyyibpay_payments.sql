-- ToyyibPay bulk-order payment ledger and verified payment state.
alter table public.bulk_orders
  add column if not exists payment_status text not null default 'unpaid',
  add column if not exists paid_at timestamptz,
  add column if not exists payment_bill_code text,
  add column if not exists payment_reference text,
  add column if not exists payment_amount numeric(12,2),
  add column if not exists payment_updated_at timestamptz;

alter table public.bulk_orders
  drop constraint if exists bulk_orders_payment_status_check;
alter table public.bulk_orders
  add constraint bulk_orders_payment_status_check
  check (payment_status in ('unpaid','pending','paid','failed'));

create table if not exists public.bulk_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  bulk_order_id uuid not null references public.bulk_orders(id) on delete cascade,
  request_number text not null references public.bulk_orders(request_number) on delete cascade,
  bill_code text not null unique,
  external_reference text not null unique,
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  gateway_reference text,
  gateway_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists idx_bulk_payment_attempts_order
  on public.bulk_payment_attempts(bulk_order_id, created_at desc);
create index if not exists idx_bulk_payment_attempts_status
  on public.bulk_payment_attempts(status);

alter table public.bulk_payment_attempts enable row level security;
revoke all on public.bulk_payment_attempts from public, anon, authenticated;
revoke all on public.bulk_orders from anon, authenticated;

-- Customer tracking can see payment state only when both request reference and
-- high-entropy tracking token match. Payment writes remain server/service-role only.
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
    'customer_name',b.customer_name,
    'pickup_date',b.pickup_date,
    'pickup_time',b.pickup_time,
    'estimated_total',b.estimated_total,
    'status',b.status,
    'payment_status',b.payment_status,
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

revoke all on function public.get_bulk_order_status(text,text) from public;
grant execute on function public.get_bulk_order_status(text,text) to anon, authenticated;
