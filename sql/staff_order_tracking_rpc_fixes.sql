-- Smart M Coffee: secured staff-order and public tracking RPCs
-- Run in Supabase SQL Editor. Do not grant direct UPDATE on public.orders.
-- Staff changes must go through set_order_estimated_minutes/set_order_status.

create or replace function public.get_staff_orders_live()
returns table (
  id bigint,
  order_number text,
  queue_number integer,
  customer_name text,
  customer_email text,
  customer_phone text,
  subtotal numeric,
  tax numeric,
  total numeric,
  payment_method text,
  payment_details jsonb,
  pickup_mode text,
  pickup_time timestamptz,
  estimated_minutes integer,
  estimated_ready_at timestamptz,
  status public.order_status,
  tracking_token text,
  created_at timestamptz,
  updated_at timestamptz,
  items jsonb
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if auth.uid() is null or not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to view staff orders' using errcode = '42501';
  end if;

  return query
  select
    o.id,
    o.order_number,
    o.queue_number,
    o.customer_name,
    o.customer_email,
    o.customer_phone,
    o.subtotal,
    o.tax,
    o.total,
    o.payment_method,
    o.payment_details,
    o.pickup_mode,
    o.pickup_time,
    o.estimated_minutes,
    o.estimated_ready_at,
    o.status,
    o.tracking_token,
    o.created_at,
    o.updated_at,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'name', i.name,
            'unit_price', i.unit_price,
            'quantity', i.quantity,
            'line_total', i.line_total,
            'options', i.options,
            'created_at', i.created_at
          )
          order by i.created_at asc
        )
        from public.order_items i
        where i.order_id = o.id
      ),
      '[]'::jsonb
    ) as items
  from public.orders o
  where o.status not in ('completed', 'cancelled')
  order by
    case
      when lower(coalesce(o.pickup_mode, '')) in ('schedule', 'scheduled')
        or o.pickup_time is not null then 0
      else 1
    end,
    coalesce(o.pickup_time, o.created_at) asc,
    o.created_at desc;
end;
$function$;

revoke all on function public.get_staff_orders_live() from public, anon, authenticated;
grant execute on function public.get_staff_orders_live() to authenticated;

-- Recreate because the returned table now includes estimated_ready_at and payment_method.
drop function if exists public.get_order_for_tracking(bigint, text);

create function public.get_order_for_tracking(
  p_order_id bigint,
  p_tracking_token text
)
returns table (
  id bigint,
  order_number text,
  queue_number integer,
  customer_email text,
  payment_method text,
  payment_details jsonb,
  status public.order_status,
  pickup_mode text,
  pickup_time timestamptz,
  subtotal numeric,
  tax numeric,
  total numeric,
  estimated_minutes integer,
  estimated_ready_at timestamptz,
  created_at timestamptz,
  items jsonb
)
language sql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select
    o.id,
    o.order_number,
    o.queue_number,
    o.customer_email,
    o.payment_method,
    o.payment_details,
    o.status,
    o.pickup_mode,
    o.pickup_time,
    o.subtotal,
    o.tax,
    o.total,
    o.estimated_minutes,
    o.estimated_ready_at,
    o.created_at,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'name', i.name,
            'unit_price', i.unit_price,
            'quantity', i.quantity,
            'line_total', i.line_total,
            'options', i.options
          )
          order by i.created_at asc
        )
        from public.order_items i
        where i.order_id = o.id
      ),
      '[]'::jsonb
    ) as items
  from public.orders o
  where o.id = p_order_id
    and o.tracking_token = p_tracking_token;
$function$;

-- Public tracking is limited by the matching order ID + unguessable tracking token.
revoke all on function public.get_order_for_tracking(bigint, text) from public, anon, authenticated;
grant execute on function public.get_order_for_tracking(bigint, text) to anon, authenticated;
