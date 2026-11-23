-- Final reporting, finance, order-queue, and pickup-slot function definitions.
-- Apply after sql/admin_portal_completion_migration.sql and sql/admin_portal_latest_workflows.sql.
begin;
CREATE OR REPLACE FUNCTION public.finance_capture_order_item_cost()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_cost numeric(10,2);
  v_addon_id text;
  v_addon_name text;
begin
  if new.menu_item_id is not null then
    select mc.cost_price into v_cost from public.menu_costs mc where mc.menu_item_id=new.menu_item_id;
    if v_cost is not null then
      insert into public.order_item_costs(order_item_id,menu_item_id,cost_price)
      values(new.id,new.menu_item_id,v_cost) on conflict(order_item_id) do nothing;
    end if;
  end if;

  if jsonb_typeof(new.options->'addon_ids')='array' then
    for v_addon_id in select jsonb_array_elements_text(new.options->'addon_ids')
    loop
      select m.name,mc.cost_price into v_addon_name,v_cost
      from public.menu m left join public.menu_costs mc on mc.menu_item_id=m.id
      where m.id=v_addon_id and m.category='Add On';
      if v_cost is not null then
        insert into public.order_item_cost_components(order_item_id,component_key,component_name,cost_price)
        values(new.id,v_addon_id,coalesce(v_addon_name,v_addon_id),v_cost)
        on conflict(order_item_id,component_key) do nothing;
      end if;
    end loop;
  end if;
  return new;
end;
$function$;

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
  if p_start is null or p_end is null or p_start>p_end then raise exception 'A valid start and end date are required'; end if;

  select coalesce(sum(o.subtotal),0) into v_revenue
  from public.orders o
  where o.status='completed' and o.payment_status='paid' and o.created_at>=(p_start::timestamp at time zone 'Asia/Kuching') and o.created_at<((p_end+1)::timestamp at time zone 'Asia/Kuching');

  with item_components as (
    select oi.id,oi.quantity,
      1 +
      case when jsonb_typeof(oi.options->'addon_ids')='array' then (
        select count(*)::integer
        from jsonb_array_elements_text(oi.options->'addon_ids') addon_id(value)
        left join public.menu addon_menu on addon_menu.id=addon_id.value
        where lower(coalesce(addon_menu.name,''))<>'fresh milk'
      )
      when jsonb_typeof(oi.options->'addons')='array'
        then jsonb_array_length(oi.options->'addons') + case when nullif(btrim(oi.options->>'milk'),'') is not null and lower(btrim(oi.options->>'milk'))<>'fresh milk' then 1 else 0 end
      else case when nullif(btrim(oi.options->>'milk'),'') is not null and lower(btrim(oi.options->>'milk'))<>'fresh milk' then 1 else 0 end
      end as expected_count,
      case when base.order_item_id is not null then 1 else 0 end +
      coalesce(addons.costed_count,0) as costed_count,
      coalesce(base.cost_price,0)*oi.quantity + coalesce(addons.addon_cost,0)*oi.quantity as total_cost
    from public.orders o
    join public.order_items oi on oi.order_id=o.id
    left join public.order_item_costs base on base.order_item_id=oi.id
    left join lateral (
      select count(*)::bigint as costed_count,coalesce(sum(c.cost_price),0) as addon_cost
      from public.order_item_cost_components c where c.order_item_id=oi.id
    ) addons on true
    where o.status='completed' and o.payment_status='paid' and o.created_at>=(p_start::timestamp at time zone 'Asia/Kuching') and o.created_at<((p_end+1)::timestamp at time zone 'Asia/Kuching')
  )
  select coalesce(sum(expected_count),0),coalesce(sum(costed_count),0),coalesce(sum(total_cost),0)
  into v_expected,v_costed,v_cogs from item_components;

  v_missing:=greatest(v_expected-v_costed,0);

  select coalesce(sum(e.amount),0) into v_expenses
  from public.operating_expenses e where e.expense_date between p_start and p_end;

  return jsonb_build_object(
    'completed_order_value',round(v_revenue,2),
    'cogs',round(v_cogs,2),
    'gross_profit',case when v_missing=0 then round(v_revenue-v_cogs,2) else null end,
    'operating_expenses',round(v_expenses,2),
    'net_profit',case when v_missing=0 then round(v_revenue-v_cogs-v_expenses,2) else null end,
    'margin_percent',case when v_revenue>0 and v_missing=0 then round(((v_revenue-v_cogs-v_expenses)/v_revenue)*100,2) else null end,
    'item_count',v_expected,
    'costed_item_count',v_costed,
    'missing_cost_count',v_missing,
    'cost_coverage_percent',case when v_expected=0 then 100 else round((v_costed::numeric/v_expected)*100,2) end
  );
end;
$function$;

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
$function$;

CREATE OR REPLACE FUNCTION public.get_admin_customers(p_page integer DEFAULT 1, p_page_size integer DEFAULT 12, p_search text DEFAULT NULL::text, p_start_date timestamp with time zone DEFAULT NULL::timestamp with time zone, p_end_date timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := least(greatest(coalesce(p_page_size, 12), 1), 100);
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_total_count integer;
  v_global_customer_count integer;
  v_total_orders integer;
  v_total_revenue numeric(12,2);
begin
  if not public.is_admin() then
    raise exception 'Not authorized to view customers';
  end if;

  if p_start_date is not null and p_end_date is not null and p_end_date <= p_start_date then
    raise exception 'Invalid customer activity date range';
  end if;

  with customer_groups as (
    select case
      when nullif(btrim(o.customer_email), '') is not null then 'email:' || lower(btrim(o.customer_email))
      when nullif(btrim(o.customer_phone), '') is not null then 'phone:' || btrim(o.customer_phone)
      else 'order:' || o.id::text
    end as customer_key
    from public.orders o
  )
  select count(*)::integer
  into v_global_customer_count
  from (
    select customer_key
    from customer_groups
    group by customer_key
  ) grouped_customers;

  with customer_groups as (
    select case
      when nullif(btrim(o.customer_email), '') is not null then 'email:' || lower(btrim(o.customer_email))
      when nullif(btrim(o.customer_phone), '') is not null then 'phone:' || btrim(o.customer_phone)
      else 'order:' || o.id::text
    end as customer_key,
    o.id,
    o.customer_name,
    o.customer_email,
    o.customer_phone,
    o.subtotal,
    o.status,
    o.payment_status,
    o.created_at
    from public.orders o
    where (p_start_date is null or o.created_at >= p_start_date)
      and (p_end_date is null or o.created_at < p_end_date)
  )
  select count(*)::integer
  into v_total_count
  from (
    select customer_key
    from customer_groups
    group by customer_key
    having v_search is null or bool_or(
      lower(coalesce(customer_name, '')) like '%' || v_search || '%'
      or lower(coalesce(customer_email, '')) like '%' || v_search || '%'
      or lower(coalesce(customer_phone, '')) like '%' || v_search || '%'
    )
  ) grouped_customers;

  select count(*)::integer, coalesce(sum(case when o.status = 'completed' and o.payment_status = 'paid' then o.subtotal else 0 end), 0)::numeric(12,2)
  into v_total_orders, v_total_revenue
  from public.orders o;

  return jsonb_build_object(
    'page', v_page,
    'page_size', v_page_size,
    'global_customer_count', v_global_customer_count,
    'total_count', v_total_count,
    'total_pages', case when v_total_count = 0 then 0 else ceil(v_total_count::numeric / v_page_size)::integer end,
    'total_orders', v_total_orders,
    'total_revenue', v_total_revenue,
    'customers', coalesce((
      with customer_groups as (
        select case
          when nullif(btrim(o.customer_email), '') is not null then 'email:' || lower(btrim(o.customer_email))
          when nullif(btrim(o.customer_phone), '') is not null then 'phone:' || btrim(o.customer_phone)
          else 'order:' || o.id::text
        end as customer_key,
        o.id,
        o.customer_name,
        o.customer_email,
        o.customer_phone,
        o.subtotal,
        o.status,
        o.payment_status,
        o.created_at
        from public.orders o
        where (p_start_date is null or o.created_at >= p_start_date)
          and (p_end_date is null or o.created_at < p_end_date)
      )
      select jsonb_agg(customer_row order by customer_row.last_order_at desc, customer_row.customer_key asc)
      from (
        select
          customer_key,
          (array_agg(customer_name order by created_at desc, id desc))[1] as name,
          (array_agg(nullif(customer_email, '') order by created_at desc, id desc))[1] as email,
          (array_agg(nullif(customer_phone, '') order by created_at desc, id desc))[1] as phone,
          count(*)::integer as order_count,
          coalesce(sum(case when status = 'completed' and payment_status = 'paid' then subtotal else 0 end), 0)::numeric(12,2) as total_spent,
          max(created_at) as last_order_at
        from customer_groups
        group by customer_key
        having v_search is null or bool_or(
          lower(coalesce(customer_name, '')) like '%' || v_search || '%'
          or lower(coalesce(customer_email, '')) like '%' || v_search || '%'
          or lower(coalesce(customer_phone, '')) like '%' || v_search || '%'
        )
        order by last_order_at desc, customer_key asc
        limit v_page_size
        offset (v_page - 1) * v_page_size
      ) customer_row
    ), '[]'::jsonb)
  );
end;
$function$;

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
    where o.status = 'completed'
      and o.payment_status = 'paid'
    group by coalesce(i.menu_item_id, 'name:' || lower(i.name)), i.name
  )
  select jsonb_build_object(
    'total_revenue', coalesce(sum(o.subtotal) filter (where o.status = 'completed' and o.payment_status = 'paid'), 0)::numeric(12,2),
    'total_orders', count(*)::integer,
    'completed_orders', count(*) filter (where o.status = 'completed' and o.payment_status = 'paid')::integer,
    'cancelled_orders', count(*) filter (where o.status = 'cancelled')::integer,
    'average_order_value', coalesce(
      sum(o.subtotal) filter (where o.status = 'completed' and o.payment_status = 'paid')
      / nullif(count(*) filter (where o.status = 'completed' and o.payment_status = 'paid'), 0),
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
      coalesce(sum(o.subtotal) filter (where o.status = 'completed' and o.payment_status = 'paid'), 0)::numeric(12,2) as revenue,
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
      and o.status = 'completed'
      and o.payment_status = 'paid'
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
  from item_totals;

  select coalesce(jsonb_agg(jsonb_build_object(
    'label', 'Selected period',
    'selected_revenue', coalesce((
      select sum(o.subtotal)
      from public.orders o
      where o.status = 'completed'
        and o.payment_status = 'paid'
        and o.created_at >= p_start_date
        and o.created_at < p_end_date
    ), 0)::numeric(12,2),
    'previous_revenue', coalesce((
      select sum(o.subtotal)
      from public.orders o
      where o.status = 'completed'
        and o.payment_status = 'paid'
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
    'recognised_sales_definition', 'Recognised sales include only orders with status=completed and payment_status=paid; revenue is subtotal before tax. Refund accounting is not included.',
    'peak_hours_definition', 'All orders grouped into one-hour buckets from 08:30 to 16:30 Asia/Kuching. Public holidays are not enforced.',
    'product_category_definition', 'Historical order items do not have a reliable category relationship, so category is shown only when supported by stored data.'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_pickup_slots(p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 v_settings jsonb;
 v_hours jsonb;
 v_row jsonb;
 v_open time;
 v_close time;
 v_slot time;
 v_slots jsonb:='[]'::jsonb;
 v_slot_timestamp timestamptz;
 v_count integer;
 v_max integer;
 v_min_lead integer;
 v_max_advance integer;
 v_day text;
begin
 if p_date is null then raise exception 'Pickup date is required'; end if;
 v_settings:=coalesce((select setting_value from public.admin_settings where setting_key='orders'),'{}'::jsonb);
 v_hours:=coalesce((select setting_value from public.admin_settings where setting_key='hours'),'[]'::jsonb);
 if not coalesce((v_settings->>'enableScheduled')::boolean,true) then return '[]'::jsonb; end if;
 v_day:=trim(to_char(p_date,'FMDay'));
 select h into v_row from jsonb_array_elements(v_hours) h where h->>'day'=v_day limit 1;
 if v_row is null or coalesce((v_row->>'open')::boolean,false)=false then return '[]'::jsonb; end if;
 v_open:=(v_row->>'from')::time;
 v_close:=(v_row->>'to')::time;
 v_max:=greatest(coalesce((v_settings->>'maxPerSlot')::integer,10),1);
 v_min_lead:=greatest(coalesce((v_settings->>'minLead')::integer,60),0);
 v_max_advance:=greatest(coalesce((v_settings->>'maxAdvance')::integer,7),1);
 if p_date < (now() at time zone 'Asia/Kuching')::date
    or p_date > ((now() at time zone 'Asia/Kuching')::date+v_max_advance) then return '[]'::jsonb; end if;
 v_slot:=v_open;
 while v_slot < v_close loop
   v_slot_timestamp:=(p_date+v_slot) at time zone 'Asia/Kuching';
   select count(*) into v_count from public.orders o
   where o.pickup_mode='schedule' and o.status in ('queued','preparing','ready')
     and date_trunc('minute',o.pickup_time)=date_trunc('minute',v_slot_timestamp);
   if v_slot_timestamp>=now()+make_interval(mins=>v_min_lead) and v_count<v_max then
     v_slots:=v_slots||jsonb_build_array(jsonb_build_object('time',to_char(v_slot,'HH24:MI'),'remaining',v_max-v_count));
   end if;
   v_slot:=v_slot+interval '30 minutes';
 end loop;
 return v_slots;
end;
$function$;

create or replace function public.is_order_admin()
returns boolean
language sql
stable
security definer
set search_path=pg_catalog,public,auth
as $function$
  select exists(
    select 1 from public.employees e
    where (e.auth_id=auth.uid()
      or lower(coalesce(e.email,''))=lower(coalesce(auth.jwt()->>'email',''))
      or e.id::text=auth.uid()::text)
      and lower(coalesce(e.role,'')) in ('admin','owner')
      and lower(coalesce(e.status,'active')) in ('active','approved')
  );
$function$;

drop function if exists public.set_order_status(bigint,public.order_status,text);

create or replace function public.set_order_status(
  p_order_id bigint,
  p_status public.order_status,
  p_note text default null,
  p_expected_current_status public.order_status default null
)
returns table(id bigint,status public.order_status,updated_at timestamptz)
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $function$
declare
  v_previous public.order_status;
  v_payment_status text;
  v_is_admin boolean := public.is_order_admin();
  v_staff_allowed boolean;
begin
  select exists(
    select 1 from public.employees e
    where (e.auth_id=auth.uid()
      or lower(coalesce(e.email,''))=lower(coalesce(auth.jwt()->>'email',''))
      or e.id::text=auth.uid()::text)
      and lower(coalesce(e.role,''))='staff'
      and lower(coalesce(e.status,'active')) in ('active','approved')
      and coalesce(e.dashboard_access,false)=true
  ) into v_staff_allowed;
  if not (v_is_admin or v_staff_allowed) then
    raise exception 'Not authorized to update orders' using errcode='42501';
  end if;
  if p_expected_current_status is null then
    raise exception 'Refresh this order and retry: expected current status is required' using errcode='22023';
  end if;
  if p_status='cancelled' then
    if not v_is_admin then raise exception 'Only Owner/Admin can cancel orders' using errcode='42501'; end if;
    if nullif(btrim(p_note),'') is null then
      raise exception 'A cancellation reason is required' using errcode='22023';
    end if;
  end if;
  select o.status,o.payment_status into v_previous,v_payment_status
  from public.orders o where o.id=p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_previous is distinct from p_expected_current_status then
    raise exception 'Order status changed from % to %. Refresh the order before trying again.',
      p_expected_current_status,v_previous using errcode='40001';
  end if;
  if p_status=v_previous then
    return query select o.id,o.status,o.updated_at from public.orders o where o.id=p_order_id;
    return;
  end if;
  if v_payment_status<>'paid' then
    raise exception 'This order is not paid. It cannot enter the kitchen workflow.' using errcode='23514';
  end if;
  if not (
    (v_previous='queued' and p_status='preparing')
    or (v_previous='preparing' and p_status='ready')
    or (v_previous='ready' and p_status='completed')
    or (v_is_admin and v_previous in ('queued','preparing','ready') and p_status='cancelled')
  ) then
    raise exception 'Invalid order status transition: % to %',v_previous,p_status using errcode='22023';
  end if;
  update public.orders o set status=p_status,updated_by=auth.uid(),updated_at=now() where o.id=p_order_id;
  insert into public.order_status_history(order_id,status,note,changed_by)
  values(p_order_id,p_status,coalesce(nullif(btrim(p_note),''),'Status changed'),auth.uid());
  return query select o.id,o.status,o.updated_at from public.orders o where o.id=p_order_id;
end;
$function$;

drop function if exists public.get_staff_orders(integer,integer,text,text);

create or replace function public.get_staff_orders(
  p_page integer default 1,
  p_page_size integer default 12,
  p_search text default null,
  p_status text default null,
  p_date_from date default current_date,
  p_date_to date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $function$
declare
  v_page integer := greatest(coalesce(p_page,1),1);
  v_page_size integer := least(greatest(coalesce(p_page_size,12),1),100);
  v_search text := nullif(lower(btrim(coalesce(p_search,''))),'');
  v_start timestamptz;
  v_end timestamptz;
  v_total integer;
  v_orders jsonb;
  v_counts jsonb;
  v_is_admin boolean := public.is_order_admin();
  v_is_authorized_staff boolean;
begin
  select exists(
    select 1 from public.employees e
    where (e.auth_id=auth.uid()
      or lower(coalesce(e.email,''))=lower(coalesce(auth.jwt()->>'email',''))
      or e.id::text=auth.uid()::text)
      and lower(coalesce(e.role,''))='staff'
      and lower(coalesce(e.status,'active')) in ('active','approved')
      and coalesce(e.dashboard_access,false)=true
  ) into v_is_authorized_staff;
  if not (v_is_admin or v_is_authorized_staff) then
    raise exception 'Order access requires Owner/Admin or active staff with dashboard access'
      using errcode='42501';
  end if;
  if p_status is not null and p_status not in ('queued','preparing','ready','completed','cancelled','unpaid') then
    raise exception 'Unsupported order filter';
  end if;
  if not v_is_admin and p_status is not null and p_status not in ('queued','preparing','ready') then
    raise exception 'Staff can only view live kitchen orders' using errcode='42501';
  end if;
  if p_date_from is not null and p_date_to is not null and p_date_from>p_date_to then
    raise exception 'The start date cannot be after the end date';
  end if;
  if p_date_from is not null then v_start:=p_date_from::timestamp at time zone 'Asia/Kuching'; end if;
  if p_date_to is not null then v_end:=(p_date_to+1)::timestamp at time zone 'Asia/Kuching'; end if;

  select jsonb_build_object(
    'queued',count(*) filter(where o.status='queued' and o.payment_status='paid'),
    'preparing',count(*) filter(where o.status='preparing' and o.payment_status='paid'),
    'ready',count(*) filter(where o.status='ready' and o.payment_status='paid'),
    'completed',count(*) filter(where v_is_admin and o.status='completed' and o.payment_status='paid'
      and (v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end)),
    'cancelled',count(*) filter(where v_is_admin and o.status='cancelled' and o.payment_status='paid'
      and (v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end))
  ) into v_counts from public.orders o;

  select count(*)::integer into v_total
  from public.orders o
  where (
      (p_status='unpaid' and o.payment_status<>'paid')
      or (coalesce(p_status,'all')<>'unpaid' and o.payment_status='paid'
          and (p_status is null or o.status=p_status::public.order_status))
    )
    and (v_is_admin or o.status in ('queued','preparing','ready'))
    and (p_status in ('queued','preparing','ready')
      or ((v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end)))
    and (
      v_search is null
      or lower(coalesce(o.order_number,'')) like '%'||v_search||'%'
      or o.id::text like '%'||v_search||'%'
      or lower(coalesce(o.customer_name,'')) like '%'||v_search||'%'
      or lower(coalesce(o.customer_email,'')) like '%'||v_search||'%'
      or regexp_replace(coalesce(o.customer_phone,''),'[^0-9]','','g') like '%'||regexp_replace(v_search,'[^0-9]','','g')||'%'
      or lower(coalesce(o.toyyibpay_bill_code,'')) like '%'||v_search||'%'
      or lower(coalesce(o.payment_reference,'')) like '%'||v_search||'%'
      or lower(coalesce(o.payment_details->>'billCode','')) like '%'||v_search||'%'
      or lower(coalesce(o.payment_details->>'bill_code','')) like '%'||v_search||'%'
      or lower(coalesce(o.payment_details->>'BillCode','')) like '%'||v_search||'%'
      or lower(coalesce(o.payment_details->>'billcode','')) like '%'||v_search||'%'
      or exists(select 1 from public.order_items si where si.order_id=o.id and lower(coalesce(si.name,'')) like '%'||v_search||'%')
    );

  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]'::jsonb)
  into v_orders
  from (
    select o.id,o.order_number,o.queue_number,o.customer_name,o.customer_email,o.customer_phone,
      o.subtotal,o.tax,o.total,o.payment_method,o.payment_details,o.payment_status,
      o.toyyibpay_bill_code,o.payment_reference,o.paid_at,o.pickup_mode,o.pickup_time,
      o.estimated_minutes,o.status,o.tracking_token,o.created_at,o.updated_at,
      exists(select 1 from public.order_status_history h
        where h.order_id=o.id and lower(coalesce(h.note,'')) like '%reschedul%') as is_rescheduled,
      coalesce((select jsonb_agg(jsonb_build_object(
        'name',i.name,'unit_price',i.unit_price,'quantity',i.quantity,
        'line_total',i.line_total,'options',i.options,'created_at',i.created_at
      ) order by i.created_at asc) from public.order_items i where i.order_id=o.id),'[]'::jsonb) as items
    from public.orders o
    where (
        (p_status='unpaid' and o.payment_status<>'paid')
        or (coalesce(p_status,'all')<>'unpaid' and o.payment_status='paid'
            and (p_status is null or o.status=p_status::public.order_status))
      )
      and (v_is_admin or o.status in ('queued','preparing','ready'))
      and (p_status in ('queued','preparing','ready')
        or ((v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end)))
      and (
        v_search is null
        or lower(coalesce(o.order_number,'')) like '%'||v_search||'%'
        or o.id::text like '%'||v_search||'%'
        or lower(coalesce(o.customer_name,'')) like '%'||v_search||'%'
        or lower(coalesce(o.customer_email,'')) like '%'||v_search||'%'
        or regexp_replace(coalesce(o.customer_phone,''),'[^0-9]','','g') like '%'||regexp_replace(v_search,'[^0-9]','','g')||'%'
        or lower(coalesce(o.toyyibpay_bill_code,'')) like '%'||v_search||'%'
        or lower(coalesce(o.payment_reference,'')) like '%'||v_search||'%'
        or lower(coalesce(o.payment_details->>'billCode','')) like '%'||v_search||'%'
        or lower(coalesce(o.payment_details->>'bill_code','')) like '%'||v_search||'%'
      or lower(coalesce(o.payment_details->>'BillCode','')) like '%'||v_search||'%'
      or lower(coalesce(o.payment_details->>'billcode','')) like '%'||v_search||'%'
        or exists(select 1 from public.order_items si where si.order_id=o.id and lower(coalesce(si.name,'')) like '%'||v_search||'%')
      )
    order by o.created_at desc limit v_page_size offset (v_page-1)*v_page_size
  ) q;

  return jsonb_build_object(
    'page',v_page,'page_size',v_page_size,'total_count',v_total,
    'total_pages',case when v_total=0 then 0 else ceil(v_total::numeric/v_page_size)::integer end,
    'status_counts',coalesce(v_counts,'{}'::jsonb),'orders',coalesce(v_orders,'[]'::jsonb)
  );
end;
$function$;

-- Keep internal role resolution callable only from SECURITY DEFINER functions owned by the database role.
revoke all on function public.is_order_admin() from public,anon,authenticated;

-- Restrict API execution to authenticated users and preserve the optimistic status contract.
revoke all on function public.get_staff_orders(integer,integer,text,text,date,date) from public,anon;
grant execute on function public.get_staff_orders(integer,integer,text,text,date,date) to authenticated;
revoke all on function public.set_order_status(bigint,public.order_status,text,public.order_status) from public,anon;
grant execute on function public.set_order_status(bigint,public.order_status,text,public.order_status) to authenticated;

commit;
notify pgrst,'reload schema';
