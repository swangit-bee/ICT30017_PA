-- Focused Order Management correctness fix.
-- Apply after order_management_hardening_migration.sql.
create or replace function public.get_staff_orders(
  p_page integer default 1,
  p_page_size integer default 12,
  p_search text default null,
  p_status text default null,
  p_date_from date default null,
  p_date_to date default null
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
  ) into v_is_authorized_staff;

  if not (v_is_admin or v_is_authorized_staff) then
    raise exception 'Order access requires Owner/Admin or active staff'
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

  -- Live kitchen counts are global; historical and payment counts follow the selected date range.
  select jsonb_build_object(
    'all_orders',count(*) filter(where v_is_admin
      and (v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end)
      or not v_is_admin and o.status in ('queued','preparing','ready') and o.payment_status='paid'),
    'queued',count(*) filter(where o.status='queued' and o.payment_status='paid'),
    'preparing',count(*) filter(where o.status='preparing' and o.payment_status='paid'),
    'ready',count(*) filter(where o.status='ready' and o.payment_status='paid'),
    'completed',count(*) filter(where v_is_admin and o.status='completed' and o.payment_status='paid'
      and (v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end)),
    'cancelled',count(*) filter(where v_is_admin and o.status='cancelled' and o.payment_status='paid'
      and (v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end)),
    'unpaid',count(*) filter(where v_is_admin and o.payment_status='pending'
      and (v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end))
  ) into v_counts from public.orders o;

  select count(*)::integer into v_total
  from public.orders o
  where (
      p_status is null
      or (p_status='unpaid' and o.payment_status='pending')
      or (p_status in ('queued','preparing','ready','completed','cancelled')
          and o.status=p_status::public.order_status and o.payment_status='paid')
    )
    and (v_is_admin or o.status in ('queued','preparing','ready') and o.payment_status='paid')
    and (p_status in ('queued','preparing','ready')
      or ((v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end)))
    and (
      v_search is null
      or lower(coalesce(o.order_number,'')) like '%'||v_search||'%'
      or o.id::text like '%'||v_search||'%'
      or lower(coalesce(o.customer_name,'')) like '%'||v_search||'%'
      or lower(coalesce(o.customer_email,'')) like '%'||v_search||'%'
      or (regexp_replace(v_search,'[^0-9]','','g')<>'' and regexp_replace(coalesce(o.customer_phone,''),'[^0-9]','','g') like '%'||regexp_replace(v_search,'[^0-9]','','g')||'%')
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
        p_status is null
        or (p_status='unpaid' and o.payment_status='pending')
        or (p_status in ('queued','preparing','ready','completed','cancelled')
            and o.status=p_status::public.order_status and o.payment_status='paid')
      )
      and (v_is_admin or o.status in ('queued','preparing','ready') and o.payment_status='paid')
      and (p_status in ('queued','preparing','ready')
        or ((v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end)))
      and (
        v_search is null
        or lower(coalesce(o.order_number,'')) like '%'||v_search||'%'
        or o.id::text like '%'||v_search||'%'
        or lower(coalesce(o.customer_name,'')) like '%'||v_search||'%'
        or lower(coalesce(o.customer_email,'')) like '%'||v_search||'%'
        or (regexp_replace(v_search,'[^0-9]','','g')<>'' and regexp_replace(coalesce(o.customer_phone,''),'[^0-9]','','g') like '%'||regexp_replace(v_search,'[^0-9]','','g')||'%')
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

revoke all on function public.get_staff_orders(integer,integer,text,text,date,date) from public,anon;
grant execute on function public.get_staff_orders(integer,integer,text,text,date,date) to authenticated;
notify pgrst,'reload schema';
