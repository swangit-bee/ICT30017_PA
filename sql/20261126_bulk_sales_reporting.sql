-- M Coffee: separate verified Bulk Sales reporting
-- Additive migration. Does not rewrite the existing order/reporting functions.
-- Apply only after reviewing against the deployed Supabase schema.

begin;

create or replace function public.get_dashboard_hourly_revenue(
  p_start_date timestamptz,
  p_end_date timestamptz
)
returns table(hour integer, label text, revenue numeric, orders integer)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
begin
  if not public.is_admin() then
    raise exception 'Only active administrators can view revenue analytics'
      using errcode = '42501';
  end if;

  if p_start_date is null or p_end_date is null or p_end_date <= p_start_date then
    raise exception 'A valid reporting period is required';
  end if;

  return query
  with hours as (
    select generate_series(0,23)::integer as hour_value
  ),
  totals as (
    select
      extract(hour from (o.created_at at time zone 'Asia/Kuching'))::integer as hour_value,
      coalesce(sum(o.subtotal),0)::numeric(12,2) as revenue,
      count(*)::integer as orders
    from public.orders o
    where o.status = 'completed'
      and lower(coalesce(o.payment_status,'')) = 'paid'
      and o.created_at >= p_start_date
      and o.created_at < p_end_date
    group by extract(hour from (o.created_at at time zone 'Asia/Kuching'))::integer
  )
  select
    h.hour_value,
    to_char(make_time(h.hour_value,0,0),'FMHH12 AM'),
    coalesce(t.revenue,0)::numeric,
    coalesce(t.orders,0)::integer
  from hours h
  left join totals t using(hour_value)
  order by h.hour_value;
end;
$function$;

create or replace function public.get_admin_bulk_sales_report(
  p_start_date timestamptz,
  p_end_date timestamptz
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_summary jsonb;
  v_trend jsonb;
  v_top_items jsonb;
  v_orders jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not authorized to view Bulk Sales reporting'
      using errcode = '42501';
  end if;

  if p_start_date is null or p_end_date is null or p_end_date <= p_start_date then
    raise exception 'Invalid Bulk Sales reporting date range';
  end if;

  -- Only count bulk payments whose matching gateway attempt has been verified.
  -- paid_at is used as the recognition date, not request creation or pickup date.
  with verified_bulk as (
    select b.*
    from public.bulk_orders b
    where b.paid_at >= p_start_date
      and b.paid_at < p_end_date
      and public.bulk_preparation_eligible(b.id)
  )
  select jsonb_build_object(
    'revenue', coalesce(sum(b.estimated_total),0)::numeric(12,2),
    'paid_orders', count(*)::integer,
    'total_cups', coalesce(sum(b.total_cups),0)::integer,
    'average_order_value', coalesce(avg(b.estimated_total),0)::numeric(12,2)
  )
  into v_summary
  from verified_bulk b;

  with days as (
    select generate_series(
      date_trunc('day', p_start_date at time zone 'Asia/Kuching'),
      date_trunc('day', (p_end_date - interval '1 microsecond') at time zone 'Asia/Kuching'),
      interval '1 day'
    ) as day
  ),
  daily as (
    select
      d.day,
      coalesce(sum(b.estimated_total),0)::numeric(12,2) as revenue,
      count(b.id)::integer as orders,
      coalesce(sum(b.total_cups),0)::integer as cups
    from days d
    left join public.bulk_orders b
      on (b.paid_at at time zone 'Asia/Kuching') >= d.day
     and (b.paid_at at time zone 'Asia/Kuching') < d.day + interval '1 day'
     and b.paid_at >= p_start_date
     and b.paid_at < p_end_date
     and public.bulk_preparation_eligible(b.id)
    group by d.day
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'label',to_char(day,'Mon DD'),
    'revenue',revenue,
    'orders',orders,
    'cups',cups
  ) order by day),'[]'::jsonb)
  into v_trend
  from daily;

  with item_totals as (
    select
      i.menu_item_name as name,
      coalesce(sum(i.quantity),0)::integer as quantity,
      coalesce(sum(i.line_total),0)::numeric(12,2) as revenue
    from public.bulk_order_items i
    join public.bulk_orders b on b.id=i.bulk_order_id
    where b.paid_at >= p_start_date
      and b.paid_at < p_end_date
      and public.bulk_preparation_eligible(b.id)
    group by i.menu_item_name
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'name',name,'quantity',quantity,'revenue',revenue
  ) order by quantity desc,revenue desc,name),'[]'::jsonb)
  into v_top_items
  from item_totals;

  select coalesce(jsonb_agg(jsonb_build_object(
    'request_number',b.request_number,
    'customer_name',b.customer_name,
    'paid_at',b.paid_at,
    'pickup_date',b.pickup_date,
    'pickup_time',b.pickup_time,
    'total_cups',b.total_cups,
    'revenue',b.estimated_total,
    'payment_status',b.payment_status,
    'preparation_status',public.bulk_preparation_current(b.id)
  ) order by b.paid_at desc,b.request_number),'[]'::jsonb)
  into v_orders
  from public.bulk_orders b
  where b.paid_at >= p_start_date
    and b.paid_at < p_end_date
    and public.bulk_preparation_eligible(b.id);

  return jsonb_build_object(
    'summary',coalesce(v_summary,'{}'::jsonb),
    'trend',coalesce(v_trend,'[]'::jsonb),
    'top_items',coalesce(v_top_items,'[]'::jsonb),
    'orders',coalesce(v_orders,'[]'::jsonb),
    'report_timezone','Asia/Kuching',
    'recognised_sales_definition','Bulk Sales include only approved bulk requests with a verified successful payment attempt; revenue uses estimated_total and is recognised by paid_at. Bulk COGS are not included in normal-order P&L.'
  );
end;
$function$;

revoke all on function public.get_admin_bulk_sales_report(timestamptz,timestamptz) from public;
revoke execute on function public.get_admin_bulk_sales_report(timestamptz,timestamptz) from anon;
grant execute on function public.get_admin_bulk_sales_report(timestamptz,timestamptz) to authenticated;

notify pgrst, 'reload schema';

commit;
