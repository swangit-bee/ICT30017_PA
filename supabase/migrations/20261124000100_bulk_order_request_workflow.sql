-- Bulk order request workflow: customer submission, admin review, secure tracking.
-- Apply this migration in the Supabase SQL Editor before testing the workflow.

begin;

create extension if not exists pgcrypto;

create table if not exists public.bulk_order_requests (
  id uuid primary key default gen_random_uuid(),
  request_number text not null unique,
  tracking_token text not null unique default encode(gen_random_bytes(24), 'hex'),
  customer_name text not null,
  customer_email text not null,
  customer_phone text not null,
  pickup_date date not null,
  pickup_time time not null,
  items jsonb not null,
  total_cups integer not null,
  estimated_total numeric(12,2) not null,
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'approved', 'rejected')),
  rejection_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bulk_order_items_array check (jsonb_typeof(items) = 'array'),
  constraint bulk_order_total_nonnegative check (estimated_total >= 0)
);

create index if not exists bulk_order_requests_status_created_idx
  on public.bulk_order_requests (status, created_at desc);

alter table public.bulk_order_requests enable row level security;

drop policy if exists bulk_requests_admin_select on public.bulk_order_requests;
drop policy if exists bulk_requests_admin_update on public.bulk_order_requests;
create policy bulk_requests_admin_select
  on public.bulk_order_requests for select to authenticated
  using (public.is_admin());
create policy bulk_requests_admin_update
  on public.bulk_order_requests for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.bulk_order_requests from anon, authenticated;

create or replace function public.submit_bulk_order_request(p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items jsonb := p_request->'items';
  v_item jsonb;
  v_total_cups integer := 0;
  v_total numeric(12,2) := 0;
  v_qty integer;
  v_price numeric(12,2);
  v_name text;
  v_pickup_date date;
  v_ref text;
  v_row public.bulk_order_requests;
begin
  if p_request is null or jsonb_typeof(p_request) <> 'object' then
    raise exception 'Invalid bulk order request';
  end if;

  if nullif(btrim(p_request->>'customer_name'), '') is null then
    raise exception 'Customer name is required';
  end if;
  if nullif(btrim(p_request->>'customer_email'), '') is null
     or p_request->>'customer_email' !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'A valid customer email is required';
  end if;
  if nullif(btrim(p_request->>'customer_phone'), '') is null then
    raise exception 'Customer phone is required';
  end if;
  if coalesce(jsonb_typeof(v_items), '') <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'At least one bulk order item is required';
  end if;

  v_pickup_date := (p_request->>'pickup_date')::date;
  if v_pickup_date < (now() at time zone 'Asia/Kuching')::date + 7 then
    raise exception 'Bulk order pickup date must be at least 7 days in advance';
  end if;
  if nullif(p_request->>'pickup_time', '') is null then
    raise exception 'Pickup time is required';
  end if;

  for v_item in select value from jsonb_array_elements(v_items)
  loop
    v_name := nullif(btrim(v_item->>'name'), '');
    v_qty := (v_item->>'quantity')::integer;
    v_price := (v_item->>'price')::numeric;
    if v_name is null or v_qty is null or v_qty < 1 or v_price is null or v_price < 0 then
      raise exception 'Each item must have a name, positive quantity and valid price';
    end if;
    v_total_cups := v_total_cups + v_qty;
    v_total := v_total + (v_qty * v_price);
  end loop;

  if v_total_cups < 20 then
    raise exception 'Bulk orders require a minimum of 20 cups';
  end if;

  v_ref := 'B-' || to_char(now() at time zone 'Asia/Kuching', 'YYMMDD') || '-' ||
           upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 8));

  insert into public.bulk_order_requests (
    request_number, customer_name, customer_email, customer_phone,
    pickup_date, pickup_time, items, total_cups, estimated_total
  ) values (
    v_ref,
    btrim(p_request->>'customer_name'),
    lower(btrim(p_request->>'customer_email')),
    btrim(p_request->>'customer_phone'),
    v_pickup_date,
    (p_request->>'pickup_time')::time,
    v_items,
    v_total_cups,
    round(v_total, 2)
  )
  returning * into v_row;

  return jsonb_build_object(
    'request_number', v_row.request_number,
    'tracking_token', v_row.tracking_token,
    'status', v_row.status,
    'estimated_total', v_row.estimated_total,
    'created_at', v_row.created_at
  );
end;
$$;

create or replace function public.get_admin_bulk_order_requests()
returns setof jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized to review bulk order requests';
  end if;

  return query
  select to_jsonb(r) - 'tracking_token'
  from public.bulk_order_requests r
  order by r.created_at desc;
end;
$$;

create or replace function public.review_bulk_order_request(
  p_request_number text,
  p_decision text,
  p_rejection_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.bulk_order_requests;
  v_reason text := nullif(btrim(coalesce(p_rejection_reason, '')), '');
begin
  if not public.is_admin() then
    raise exception 'Not authorized to review bulk order requests';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected';
  end if;
  if p_decision = 'rejected' and v_reason is null then
    raise exception 'Please provide a rejection reason';
  end if;

  update public.bulk_order_requests
  set status = p_decision,
      rejection_reason = case when p_decision = 'rejected' then v_reason else null end,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      updated_at = now()
  where request_number = p_request_number
    and status = 'pending_approval'
  returning * into v_row;

  if not found then
    raise exception 'Request not found or has already been reviewed';
  end if;

  return jsonb_build_object(
    'request_number', v_row.request_number,
    'status', v_row.status,
    'rejection_reason', v_row.rejection_reason,
    'reviewed_at', v_row.reviewed_at
  );
end;
$$;

create or replace function public.get_bulk_order_tracking(
  p_request_number text,
  p_tracking_token text
)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'request_number', r.request_number,
    'status', r.status,
    'rejection_reason', r.rejection_reason,
    'pickup_date', r.pickup_date,
    'pickup_time', r.pickup_time,
    'estimated_total', r.estimated_total,
    'items', r.items,
    'created_at', r.created_at,
    'reviewed_at', r.reviewed_at
  )
  from public.bulk_order_requests r
  where r.request_number = p_request_number
    and r.tracking_token = p_tracking_token;
$$;

revoke all on function public.submit_bulk_order_request(jsonb) from public;
revoke all on function public.get_admin_bulk_order_requests() from public;
revoke all on function public.review_bulk_order_request(text, text, text) from public;
revoke all on function public.get_bulk_order_tracking(text, text) from public;

grant execute on function public.submit_bulk_order_request(jsonb) to anon, authenticated;
grant execute on function public.get_admin_bulk_order_requests() to authenticated;
grant execute on function public.review_bulk_order_request(text, text, text) to authenticated;
grant execute on function public.get_bulk_order_tracking(text, text) to anon, authenticated;

commit;
