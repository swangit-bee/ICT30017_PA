-- Reporting and finance hardening patch.
-- Keeps paid/completed sales definitions, top-10 product performance,
-- ToyyibPay reconciliation fields, and Owner/Admin finance access consistent.
begin;

CREATE OR REPLACE FUNCTION public.finance_assert_admin()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if auth.uid() is null or not exists (
    select 1 from public.employees e
    where e.auth_id = auth.uid()
      and lower(e.role) in ('admin','owner')
      and coalesce(lower(e.status), 'active') in ('active','approved')
  ) then
    raise exception 'Finance access is restricted to active Owners and Administrators'
      using errcode = '42501';
  end if;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.finance_get_report(p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_revenue numeric(12,2);
  v_cogs numeric(12,2);
  v_expenses numeric(12,2);
  v_expected bigint;
  v_costed bigint;
  v_missing bigint;
begin
  perform public.finance_assert_admin();
  if p_start is null or p_end is null or p_start > p_end then
    raise exception 'A valid start and end date are required';
  end if;

  select coalesce(sum(o.subtotal), 0)
    into v_revenue
  from public.orders o
  where o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid'
    and o.created_at >= (p_start::timestamp at time zone 'Asia/Kuching')
    and o.created_at < ((p_end + 1)::timestamp at time zone 'Asia/Kuching');

  with item_components as (
    select
      oi.id,
      oi.quantity,
      1
      + case
          when jsonb_typeof(oi.options->'addon_ids') = 'array' then (
            select count(*)::integer
            from jsonb_array_elements_text(oi.options->'addon_ids') as a(value)
            left join public.menu m on m.id = a.value
            where lower(coalesce(m.name, '')) <> 'fresh milk'
          )
          when jsonb_typeof(oi.options->'addons') = 'array' then (
            select count(*)::integer
            from jsonb_array_elements_text(oi.options->'addons') as a(value)
            where lower(btrim(a.value)) <> 'fresh milk'
          )
          else 0
        end
      + case
          when nullif(btrim(oi.options->>'milk'), '') is not null
            and lower(btrim(oi.options->>'milk')) <> 'fresh milk'
          then 1
          else 0
        end as expected_count,
      case when base.order_item_id is not null then 1 else 0 end
        + coalesce(addons.costed_count, 0) as costed_count,
      coalesce(base.cost_price, 0) * oi.quantity
        + coalesce(addons.addon_cost, 0) * oi.quantity as total_cost
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
    left join public.order_item_costs base on base.order_item_id = oi.id
    left join lateral (
      select
        count(*)::bigint as costed_count,
        coalesce(sum(c.cost_price), 0) as addon_cost
      from public.order_item_cost_components c
      where c.order_item_id = oi.id
    ) addons on true
    where o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid'
      and o.created_at >= (p_start::timestamp at time zone 'Asia/Kuching')
      and o.created_at < ((p_end + 1)::timestamp at time zone 'Asia/Kuching')
  )
  select
    coalesce(sum(expected_count), 0),
    coalesce(sum(costed_count), 0),
    coalesce(sum(total_cost), 0)
  into v_expected, v_costed, v_cogs
  from item_components;

  v_missing := greatest(v_expected - v_costed, 0);

  select coalesce(sum(e.amount), 0)
    into v_expenses
  from public.operating_expenses e
  where e.expense_date between p_start and p_end;

  return jsonb_build_object(
    'completed_order_value', round(v_revenue, 2),
    'cogs', round(v_cogs, 2),
    'gross_profit', case when v_missing = 0 then round(v_revenue - v_cogs, 2) else null end,
    'operating_expenses', round(v_expenses, 2),
    'net_profit', case when v_missing = 0 then round(v_revenue - v_cogs - v_expenses, 2) else null end,
    'margin_percent', case when v_revenue > 0 and v_missing = 0
      then round(((v_revenue - v_cogs - v_expenses) / v_revenue) * 100, 2) else null end,
    'item_count', v_expected,
    'costed_item_count', v_costed,
    'missing_cost_count', v_missing,
    'cost_coverage_percent', case when v_expected = 0 then 100
      else round((v_costed::numeric / v_expected) * 100, 2) end
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.finance_update_expense(p_expense_id bigint, p_expense_date date, p_category text, p_description text, p_amount numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
 perform public.finance_assert_admin();
 if p_expense_date is null or p_category not in ('Utilities','Rent','Staff Wages','Marketing','Maintenance','Other')
 or nullif(btrim(p_description),'') is null or p_amount is null or p_amount<=0 then
   raise exception 'Provide a valid date, category, description and positive amount';
 end if;
 update public.operating_expenses set expense_date=p_expense_date,category=p_category,
 description=btrim(p_description),amount=round(p_amount,2),updated_at=now()
 where id=p_expense_id;
 if not found then raise exception 'Expense not found'; end if;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.finance_get_expense_breakdown(p_start date, p_end date)
 RETURNS TABLE(category text, expense_count bigint, amount numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  perform public.finance_assert_admin();
  if p_start is null or p_end is null or p_start > p_end then
    raise exception 'A valid start and end date are required';
  end if;

  return query
  select e.category, count(*)::bigint, round(sum(e.amount), 2)
  from public.operating_expenses e
  where e.expense_date between p_start and p_end
  group by e.category
  order by sum(e.amount) desc, e.category;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.get_admin_reports(p_start_date timestamp with time zone, p_end_date timestamp with time zone, p_previous_start_date timestamp with time zone DEFAULT NULL::timestamp with time zone, p_previous_end_date timestamp with time zone DEFAULT NULL::timestamp with time zone, p_page integer DEFAULT 1, p_page_size integer DEFAULT 25, p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_sort_by text DEFAULT 'created_at'::text, p_sort_direction text DEFAULT 'desc'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_summary jsonb;
  v_trend jsonb;
  v_status_breakdown jsonb;
  v_peak_hours jsonb;
  v_top_items jsonb;
  v_orders jsonb;
  v_comparison jsonb;
  v_duration interval;
  v_peak_start time := time '08:30';
  v_peak_end time := time '16:30';
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := least(greatest(coalesce(p_page_size, 25), 1), 100);
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
  v_sort_by text := case when p_sort_by in ('order_number', 'customer_name', 'total', 'created_at', 'status') then p_sort_by else 'created_at' end;
  v_sort_direction text := case when lower(p_sort_direction) = 'asc' then 'asc' else 'desc' end;
  v_filtered_order_count integer;
  v_customer_count integer;
begin
  if not public.is_admin() then
    raise exception 'Not authorized to view reports';
  end if;

  if p_start_date is null or p_end_date is null or p_end_date <= p_start_date then
    raise exception 'Invalid report date range';
  end if;

  v_duration := p_end_date - p_start_date;

  if v_status is not null and v_status not in ('queued', 'preparing', 'ready', 'completed', 'cancelled') then
    raise exception 'Invalid report status';
  end if;

  if p_previous_start_date is not null and (p_previous_end_date is null or p_previous_end_date <= p_previous_start_date) then
    raise exception 'Invalid previous report date range';
  end if;

  with filtered_orders as (
    select o.*
    from public.orders o
    where o.created_at >= p_start_date
      and o.created_at < p_end_date
  ),
  item_totals as (
    select coalesce(i.menu_item_id, 'name:' || lower(i.name)) as product_key,
      i.name,
      coalesce(sum(i.quantity), 0)::integer as quantity,
      coalesce(sum(i.line_total), 0)::numeric(12,2) as revenue
    from public.order_items i
    join filtered_orders o on o.id = i.order_id
    where o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid'
    group by coalesce(i.menu_item_id, 'name:' || lower(i.name)), i.name
  )
  select jsonb_build_object(
    'total_revenue', coalesce(sum(o.subtotal) filter (where o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid'), 0)::numeric(12,2),
    'total_orders', count(*)::integer,
    'completed_orders', count(*) filter (where o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid')::integer,
    'cancelled_orders', count(*) filter (where o.status = 'cancelled')::integer,
    'average_order_value', coalesce(
      sum(o.subtotal) filter (where o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid')
      / nullif(count(*) filter (where o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid'), 0),
      0
    )::numeric(12,2),
    'top_item', coalesce((select name from item_totals order by quantity desc, revenue desc, name limit 1), null),
    'top_item_revenue', coalesce((select revenue from item_totals order by revenue desc, quantity desc, name limit 1), 0)
  )
  into v_summary
  from filtered_orders o;

  select count(distinct case when nullif(btrim(o.customer_email), '') is not null then 'email:' || lower(btrim(o.customer_email)) when nullif(btrim(o.customer_phone), '') is not null then 'phone:' || btrim(o.customer_phone) else 'order:' || o.id::text end)::integer into v_customer_count from public.orders o where o.created_at >= p_start_date and o.created_at < p_end_date;

  with days as (
    select generate_series(
      date_trunc('day', p_start_date at time zone 'Asia/Kuching'),
      date_trunc('day', (p_end_date - interval '1 microsecond') at time zone 'Asia/Kuching'),
      interval '1 day'
    ) as day
  ),
  day_totals as (
    select days.day,
      coalesce(sum(o.subtotal) filter (where o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid'), 0)::numeric(12,2) as revenue,
      count(o.id)::integer as orders
    from days
    left join public.orders o
      on (o.created_at at time zone 'Asia/Kuching') >= days.day
     and (o.created_at at time zone 'Asia/Kuching') < days.day + interval '1 day'
     and o.created_at >= p_start_date
     and o.created_at < p_end_date
    group by days.day
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'label', to_char(day_totals.day, 'Mon DD'),
    'revenue', day_totals.revenue,
    'orders', day_totals.orders
  ) order by day_totals.day), '[]'::jsonb)
  into v_trend
  from day_totals;

  select coalesce(jsonb_agg(jsonb_build_object(
    'status', statuses.status,
    'count', (select count(*) from public.orders o where o.status = statuses.status and o.created_at >= p_start_date and o.created_at < p_end_date)::integer
  ) order by statuses.sort_order), '[]'::jsonb)
  into v_status_breakdown
  from (values
    ('queued'::public.order_status, 1),
    ('preparing'::public.order_status, 2),
    ('ready'::public.order_status, 3),
    ('completed'::public.order_status, 4),
    ('cancelled'::public.order_status, 5)
  ) statuses(status, sort_order);

  with hours as (
    select generate_series(
      0,
      extract(epoch from (v_peak_end - v_peak_start))::integer / 3600 - 1
    ) as hour_offset
  ),
  hour_totals as (
     select hours.hour_offset, count(o.id)::integer as orders
     from hours
     left join public.orders o
       on (o.created_at at time zone 'Asia/Kuching')::time >= v_peak_start + make_interval(hours => hours.hour_offset)
      and (o.created_at at time zone 'Asia/Kuching')::time < v_peak_start + make_interval(hours => hours.hour_offset + 1)
      and o.created_at >= p_start_date
      and o.created_at < p_end_date
     group by hours.hour_offset
  )
  select coalesce(jsonb_agg(jsonb_build_object(
     'hour', hour_totals.hour_offset,
     'label', to_char(v_peak_start + make_interval(hours => hour_totals.hour_offset), 'FMHH:MIam'),
     'orders', hour_totals.orders
  ) order by hour_totals.hour_offset), '[]'::jsonb)
  into v_peak_hours
  from hour_totals;

  with item_totals as (
    select coalesce(i.menu_item_id, 'name:' || lower(i.name)) as product_key,
      i.name,
      coalesce(sum(i.quantity), 0)::integer as quantity,
      coalesce(sum(i.line_total), 0)::numeric(12,2) as revenue
    from public.order_items i
    join public.orders o on o.id = i.order_id
    where o.created_at >= p_start_date
      and o.created_at < p_end_date
      and o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid'
    group by coalesce(i.menu_item_id, 'name:' || lower(i.name)), i.name
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'product_key', item_totals.product_key,
    'name', item_totals.name,
    'quantity', item_totals.quantity,
    'revenue', item_totals.revenue,
    'category', null
  ) order by item_totals.quantity desc, item_totals.revenue desc, item_totals.name), '[]'::jsonb)
  into v_top_items
  from (select * from item_totals order by quantity desc, revenue desc, name limit 10) item_totals;

  select coalesce(jsonb_agg(jsonb_build_object(
    'label', 'Selected period',
    'selected_revenue', coalesce((
      select sum(o.subtotal)
      from public.orders o
      where o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid'
        and o.created_at >= p_start_date
        and o.created_at < p_end_date
    ), 0)::numeric(12,2),
    'previous_revenue', coalesce((
      select sum(o.subtotal)
      from public.orders o
      where o.status = 'completed' AND lower(coalesce(o.payment_status,'')) = 'paid'
        and o.created_at >= coalesce(p_previous_start_date, p_start_date - v_duration)
        and o.created_at < coalesce(p_previous_end_date, p_start_date)
    ), 0)::numeric(12,2)
  )), '[]'::jsonb)
  into v_comparison
  ;

  select count(*)::integer
  into v_filtered_order_count
  from public.orders o
  where o.created_at >= p_start_date
    and o.created_at < p_end_date
    and (v_status is null or o.status = v_status::public.order_status)
    and (
      v_search is null
      or lower(coalesce(o.order_number, '')) like '%' || v_search || '%'
      or o.id::text like '%' || v_search || '%'
      or lower(coalesce(o.customer_name, '')) like '%' || v_search || '%'
      or lower(coalesce(o.customer_email, '')) like '%' || v_search || '%'
      or lower(coalesce(o.customer_phone, '')) like '%' || v_search || '%'
      or exists (
        select 1 from public.order_items si
        where si.order_id = o.id
          and lower(coalesce(si.name, '')) like '%' || v_search || '%'
      )
    );

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id,
    'order_number', o.order_number,
    'customer_name', o.customer_name,
    'customer_phone', o.customer_phone,
    'pickup_mode', o.pickup_mode,
    'total', o.total,
    'status', o.status,
    'payment_status', coalesce(o.payment_status, 'unknown'),
    'toyyibpay_bill_code', o.toyyibpay_bill_code,
    'payment_reference', o.payment_reference,
    'paid_at', o.paid_at,
    'created_at', o.created_at,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', i.name,
        'quantity', i.quantity,
        'line_total', i.line_total
      ) order by i.created_at)
      from public.order_items i
      where i.order_id = o.id
    ), '[]'::jsonb)
  ) order by
    case when v_sort_by = 'order_number' and v_sort_direction = 'asc' then o.order_number end asc,
    case when v_sort_by = 'order_number' and v_sort_direction = 'desc' then o.order_number end desc,
    case when v_sort_by = 'customer_name' and v_sort_direction = 'asc' then o.customer_name end asc,
    case when v_sort_by = 'customer_name' and v_sort_direction = 'desc' then o.customer_name end desc,
    case when v_sort_by = 'total' and v_sort_direction = 'asc' then o.total end asc,
    case when v_sort_by = 'total' and v_sort_direction = 'desc' then o.total end desc,
    case when v_sort_by = 'status' and v_sort_direction = 'asc' then o.status end asc,
    case when v_sort_by = 'status' and v_sort_direction = 'desc' then o.status end desc,
    case when v_sort_by = 'created_at' and v_sort_direction = 'asc' then o.created_at end asc,
    o.created_at desc,
    o.id desc
  ), '[]'::jsonb)
  into v_orders
  from (
    select o.*
    from public.orders o
    where o.created_at >= p_start_date
      and o.created_at < p_end_date
      and (v_status is null or o.status = v_status::public.order_status)
      and (
        v_search is null
        or lower(coalesce(o.order_number, '')) like '%' || v_search || '%'
        or o.id::text like '%' || v_search || '%'
        or lower(coalesce(o.customer_name, '')) like '%' || v_search || '%'
        or lower(coalesce(o.customer_email, '')) like '%' || v_search || '%'
        or lower(coalesce(o.customer_phone, '')) like '%' || v_search || '%'
        or exists (
          select 1 from public.order_items si
          where si.order_id = o.id
            and lower(coalesce(si.name, '')) like '%' || v_search || '%'
        )
      )
    order by
      case when v_sort_by = 'order_number' and v_sort_direction = 'asc' then o.order_number end asc,
      case when v_sort_by = 'order_number' and v_sort_direction = 'desc' then o.order_number end desc,
      case when v_sort_by = 'customer_name' and v_sort_direction = 'asc' then o.customer_name end asc,
      case when v_sort_by = 'customer_name' and v_sort_direction = 'desc' then o.customer_name end desc,
      case when v_sort_by = 'total' and v_sort_direction = 'asc' then o.total end asc,
      case when v_sort_by = 'total' and v_sort_direction = 'desc' then o.total end desc,
      case when v_sort_by = 'status' and v_sort_direction = 'asc' then o.status::text end asc,
      case when v_sort_by = 'status' and v_sort_direction = 'desc' then o.status::text end desc,
      case when v_sort_by = 'created_at' and v_sort_direction = 'asc' then o.created_at end asc,
      o.created_at desc,
      o.id desc
    limit v_page_size offset (v_page - 1) * v_page_size
  ) o
  ;

  return jsonb_build_object(
    'summary', v_summary,
    'customer_count', v_customer_count,
    'trend', v_trend,
    'status_breakdown', v_status_breakdown,
    'peak_hours', v_peak_hours,
    'top_items', v_top_items,
    'comparison', v_comparison,
    'orders', v_orders,
    'orders_page', v_page,
    'orders_page_size', v_page_size,
    'orders_total_count', v_filtered_order_count,
    'orders_total_pages', case when v_filtered_order_count = 0 then 0 else ceil(v_filtered_order_count::numeric / v_page_size)::integer end,
    'report_timezone', 'Asia/Kuching',
    'recognised_sales_definition', 'Sales include only orders where status is completed and payment_status is paid; revenue is subtotal before tax.',
    'peak_hours_definition', 'All orders grouped into one-hour buckets from 08:30 to 16:30 Asia/Kuching. Public holidays are not enforced.',
    'product_category_definition', 'Historical order items do not have a reliable category relationship, so category is shown only when supported by stored data.'
  );
end;
$function$
;

revoke all on function public.finance_assert_admin() from public, anon, authenticated;
revoke all on function public.finance_get_report(date,date) from public, anon;
revoke all on function public.finance_update_expense(bigint,date,text,text,numeric) from public, anon;
revoke all on function public.finance_get_expense_breakdown(date,date) from public, anon;
revoke all on function public.get_admin_reports(timestamptz,timestamptz,timestamptz,timestamptz,integer,integer,text,text,text,text) from public, anon;

grant execute on function public.finance_get_report(date,date) to authenticated;
grant execute on function public.finance_update_expense(bigint,date,text,text,numeric) to authenticated;
grant execute on function public.finance_get_expense_breakdown(date,date) to authenticated;
grant execute on function public.get_admin_reports(timestamptz,timestamptz,timestamptz,timestamptz,integer,integer,text,text,text,text) to authenticated;

commit;
notify pgrst, 'reload schema';
