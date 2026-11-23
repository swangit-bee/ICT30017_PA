-- Customer Management: paid/completed financial rules, Kuching date filters,
-- owner/admin-only PII access, segmentation and server-side sorting.
begin;

drop function if exists public.get_admin_customers(integer,integer,text,timestamp with time zone,timestamp with time zone);
create function public.get_admin_customers(
  p_page integer default 1,
  p_page_size integer default 12,
  p_search text default null,
  p_start_date timestamptz default null,
  p_end_date timestamptz default null,
  p_segment text default 'all',
  p_sort_by text default 'recent'
)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_page integer := greatest(coalesce(p_page,1),1);
  v_page_size integer := least(greatest(coalesce(p_page_size,12),1),100);
  v_search text := nullif(lower(btrim(coalesce(p_search,''))),'');
  v_segment text := lower(coalesce(nullif(btrim(p_segment),''),'all'));
  v_sort text := lower(coalesce(nullif(btrim(p_sort_by),''),'recent'));
  v_start timestamptz;
  v_end timestamptz;
  v_total_count integer := 0;
  v_total_orders integer := 0;
  v_total_revenue numeric(12,2) := 0;
  v_customers jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not authorized to view customers' using errcode='42501';
  end if;

  if v_segment not in ('all','frequent','one-time','inactive') then
    raise exception 'Invalid customer segment' using errcode='22023';
  end if;
  if v_sort not in ('recent','spend','orders') then
    raise exception 'Invalid customer sort order' using errcode='22023';
  end if;

  -- Interpret the incoming timestamps as Kuching calendar dates. The browser
  -- sends local midnight / end-of-day offsets; normalize them here to avoid
  -- browser timezone and UTC date-boundary drift.
  if p_start_date is not null then
    v_start := ((p_start_date at time zone 'Asia/Kuching')::date::timestamp
                at time zone 'Asia/Kuching');
  end if;
  if p_end_date is not null then
    v_end := (((p_end_date at time zone 'Asia/Kuching')::date + 1)::timestamp
              at time zone 'Asia/Kuching');
  end if;
  if v_start is not null and v_end is not null and v_end <= v_start then
    raise exception 'Invalid customer activity date range' using errcode='22023';
  end if;

  with all_orders as (
    select
      case
        when nullif(btrim(o.customer_email),'') is not null then 'email:'||lower(btrim(o.customer_email))
        when nullif(btrim(o.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(o.customer_phone),'[[:space:]().-]','','g')
        else 'order:'||o.id::text
      end as customer_key,
      o.*
    from public.orders o
  ),
  paid_stats as (
    select customer_key,
      count(*) filter(where status='completed' and payment_status='paid')::integer as paid_order_count,
      coalesce(sum(subtotal) filter(where status='completed' and payment_status='paid'),0)::numeric(12,2) as paid_spend,
      max(created_at) filter(where status='completed' and payment_status='paid') as last_paid_order_at
    from all_orders
    group by customer_key
  ),
  scoped_orders as (
    select *
    from all_orders
    where (v_start is null or created_at >= v_start)
      and (v_end is null or created_at < v_end)
  ),
  customer_rows as (
    select
      so.customer_key,
      (array_agg(so.customer_name order by so.created_at desc,so.id desc))[1] as name,
      (array_agg(nullif(so.customer_email,'') order by so.created_at desc,so.id desc))[1] as email,
      (array_agg(nullif(so.customer_phone,'') order by so.created_at desc,so.id desc))[1] as phone,
      coalesce(ps.paid_order_count,0) as paid_order_count,
      coalesce(ps.paid_spend,0)::numeric(12,2) as total_spent,
      ps.last_paid_order_at,
      max(so.created_at) as last_order_at,
      count(*) filter(where so.status='completed' and so.payment_status='paid')::integer as scoped_paid_order_count,
      coalesce(sum(so.subtotal) filter(where so.status='completed' and so.payment_status='paid'),0)::numeric(12,2) as scoped_total_spent
    from scoped_orders so
    left join paid_stats ps on ps.customer_key=so.customer_key
    group by so.customer_key,ps.paid_order_count,ps.paid_spend,ps.last_paid_order_at
    having v_search is null or bool_or(
      lower(coalesce(so.customer_name,'')) like '%'||v_search||'%'
      or lower(coalesce(so.customer_email,'')) like '%'||v_search||'%'
      or lower(coalesce(so.customer_phone,'')) like '%'||v_search||'%'
    )
  ),
  segmented as (
    select cr.*,
      case
        when cr.paid_order_count=0 or cr.last_paid_order_at < now()-interval '30 days' then 'inactive'
        when cr.paid_order_count>=2 then 'frequent'
        when cr.paid_order_count=1 then 'one-time'
        else 'inactive'
      end as segment
    from customer_rows cr
  ),
  filtered as (
    select * from segmented
    where v_segment='all' or segment=v_segment
  )
  select count(*)::integer into v_total_count from filtered;

  with all_orders as (
    select
      case
        when nullif(btrim(o.customer_email),'') is not null then 'email:'||lower(btrim(o.customer_email))
        when nullif(btrim(o.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(o.customer_phone),'[[:space:]().-]','','g')
        else 'order:'||o.id::text
      end as customer_key,
      o.*
    from public.orders o
  ),
  scoped_orders as (
    select * from all_orders
    where (v_start is null or created_at>=v_start)
      and (v_end is null or created_at<v_end)
  ),
  matching_customers as (
    select so.customer_key
    from scoped_orders so
    group by so.customer_key
    having v_search is null or bool_or(
      lower(coalesce(so.customer_name,'')) like '%'||v_search||'%'
      or lower(coalesce(so.customer_email,'')) like '%'||v_search||'%'
      or lower(coalesce(so.customer_phone,'')) like '%'||v_search||'%'
    )
  )
  select count(*)::integer,
         coalesce(sum(o.subtotal),0)::numeric(12,2)
  into v_total_orders,v_total_revenue
  from scoped_orders o
  join matching_customers mc using(customer_key)
  where o.status='completed' and o.payment_status='paid'
    and exists (
      select 1 from (
        select
          a.customer_key,
          count(*) filter(where a.status='completed' and a.payment_status='paid')::integer as paid_count,
          max(a.created_at) filter(where a.status='completed' and a.payment_status='paid') as last_paid
        from all_orders a group by a.customer_key
      ) stats
      where stats.customer_key=o.customer_key
        and (v_segment='all'
          or (v_segment='inactive' and (stats.paid_count=0 or stats.last_paid < now()-interval '30 days'))
          or (v_segment='frequent' and stats.paid_count>=2 and stats.last_paid >= now()-interval '30 days')
          or (v_segment='one-time' and stats.paid_count=1 and stats.last_paid >= now()-interval '30 days'))
    );

  with all_orders as (
    select
      case
        when nullif(btrim(o.customer_email),'') is not null then 'email:'||lower(btrim(o.customer_email))
        when nullif(btrim(o.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(o.customer_phone),'[[:space:]().-]','','g')
        else 'order:'||o.id::text
      end as customer_key,
      o.*
    from public.orders o
  ),
  paid_stats as (
    select customer_key,
      count(*) filter(where status='completed' and payment_status='paid')::integer as paid_order_count,
      coalesce(sum(subtotal) filter(where status='completed' and payment_status='paid'),0)::numeric(12,2) as paid_spend,
      max(created_at) filter(where status='completed' and payment_status='paid') as last_paid_order_at
    from all_orders group by customer_key
  ),
  scoped_orders as (
    select * from all_orders
    where (v_start is null or created_at>=v_start)
      and (v_end is null or created_at<v_end)
  ),
  customer_rows as (
    select so.customer_key,
      (array_agg(so.customer_name order by so.created_at desc,so.id desc))[1] as name,
      (array_agg(nullif(so.customer_email,'') order by so.created_at desc,so.id desc))[1] as email,
      (array_agg(nullif(so.customer_phone,'') order by so.created_at desc,so.id desc))[1] as phone,
      coalesce(ps.paid_order_count,0) as paid_order_count,
      coalesce(ps.paid_spend,0)::numeric(12,2) as total_spent,
      ps.last_paid_order_at,
      max(so.created_at) as last_order_at,
      count(*) filter(where so.status='completed' and so.payment_status='paid')::integer as scoped_paid_order_count,
      coalesce(sum(so.subtotal) filter(where so.status='completed' and so.payment_status='paid'),0)::numeric(12,2) as scoped_total_spent,
      max(so.created_at) filter(where so.status='completed' and so.payment_status='paid') as scoped_last_paid_order_at
    from scoped_orders so
    left join paid_stats ps using(customer_key)
    group by so.customer_key,ps.paid_order_count,ps.paid_spend,ps.last_paid_order_at
    having v_search is null or bool_or(
      lower(coalesce(so.customer_name,'')) like '%'||v_search||'%'
      or lower(coalesce(so.customer_email,'')) like '%'||v_search||'%'
      or lower(coalesce(so.customer_phone,'')) like '%'||v_search||'%'
    )
  ),
  segmented as (
    select cr.*,
      case
        when paid_order_count=0 or last_paid_order_at < now()-interval '30 days' then 'inactive'
        when paid_order_count>=2 then 'frequent'
        when paid_order_count=1 then 'one-time'
        else 'inactive'
      end as segment
    from customer_rows cr
  ),
  filtered as (
    select * from segmented
    where v_segment='all' or segment=v_segment
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'customer_key',customer_key,'name',name,'email',email,'phone',phone,
    'order_count',scoped_paid_order_count,'total_spent',scoped_total_spent,
    'last_order_at',scoped_last_paid_order_at,'last_activity_at',last_order_at,
    'segment',segment
  ) order by
    case when v_sort='spend' then scoped_total_spent end desc nulls last,
    case when v_sort='orders' then scoped_paid_order_count end desc nulls last,
    case when v_sort='recent' then scoped_last_paid_order_at end desc nulls last,
    customer_key asc
  ),'[]'::jsonb)
  into v_customers
  from (
    select * from filtered
    order by
      case when v_sort='spend' then scoped_total_spent end desc nulls last,
      case when v_sort='orders' then scoped_paid_order_count end desc nulls last,
      case when v_sort='recent' then scoped_last_paid_order_at end desc nulls last,
      customer_key asc
    limit v_page_size offset (v_page-1)*v_page_size
  ) page_rows;

  return jsonb_build_object(
    'page',v_page,
    'page_size',v_page_size,
    'global_customer_count',v_total_count,
    'total_count',v_total_count,
    'total_pages',case when v_total_count=0 then 0 else ceil(v_total_count::numeric/v_page_size)::integer end,
    'total_orders',v_total_orders,
    'total_revenue',v_total_revenue,
    'customers',v_customers
  );
end;
$$;

create or replace function public.get_admin_customer_orders(p_customer_key text)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized to view customer orders' using errcode='42501';
  end if;
  if p_customer_key is null or not (
    p_customer_key like 'email:%' or p_customer_key like 'phone:%' or p_customer_key like 'order:%'
  ) then
    raise exception 'Invalid customer key' using errcode='22023';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',o.id,
      'order_number',o.order_number,
      'customer_name',o.customer_name,
      'customer_email',o.customer_email,
      'customer_phone',o.customer_phone,
      'subtotal',o.subtotal,
      'tax',o.tax,
      'total',o.total,
      'payment_method',o.payment_method,
      'payment_status',o.payment_status,
      'toyyibpay_bill_code',o.toyyibpay_bill_code,
      'payment_reference',o.payment_reference,
      'paid_at',o.paid_at,
      'pickup_mode',o.pickup_mode,
      'pickup_time',o.pickup_time,
      'status',o.status,
      'created_at',o.created_at,
      'items',coalesce((
        select jsonb_agg(jsonb_build_object(
          'name',i.name,
          'quantity',i.quantity,
          'unit_price',i.unit_price,
          'line_total',i.line_total,
          'options',coalesce(i.options,'{}'::jsonb)
        ) order by i.created_at asc)
        from public.order_items i where i.order_id=o.id
      ),'[]'::jsonb)
    ) order by o.created_at desc,o.id desc)
    from public.orders o
    where case
      when p_customer_key like 'email:%' then 'email:'||lower(btrim(o.customer_email))=p_customer_key
      when p_customer_key like 'phone:%' then 'phone:'||regexp_replace(btrim(o.customer_phone),'[[:space:]().-]','','g')=p_customer_key
      when p_customer_key like 'order:%' then 'order:'||o.id::text=p_customer_key
      else false
    end
  ),'[]'::jsonb);
end;
$$;

revoke all on function public.get_admin_customers(integer,integer,text,timestamptz,timestamptz,text,text) from public,anon;
revoke all on function public.get_admin_customer_orders(text) from public,anon;
grant execute on function public.get_admin_customers(integer,integer,text,timestamptz,timestamptz,text,text) to authenticated;
grant execute on function public.get_admin_customer_orders(text) to authenticated;

commit;
notify pgrst,'reload schema';
