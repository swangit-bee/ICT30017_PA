-- Combined customer directory and history for normal + bulk orders.
begin;

create or replace function public.get_admin_customers_with_bulk(
 p_page integer default 1, p_page_size integer default 12, p_search text default null,
 p_start_date timestamptz default null, p_end_date timestamptz default null,
 p_segment text default 'all', p_sort_by text default 'recent'
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare
 v_page integer:=greatest(coalesce(p_page,1),1);
 v_size integer:=least(greatest(coalesce(p_page_size,12),1),100);
 v_search text:=nullif(lower(btrim(coalesce(p_search,''))),'');
 v_segment text:=lower(coalesce(nullif(btrim(p_segment),''),'all'));
 v_sort text:=lower(coalesce(nullif(btrim(p_sort_by),''),'recent'));
 v_start timestamptz; v_end timestamptz;
 v_count integer:=0; v_orders integer:=0; v_revenue numeric(12,2):=0; v_rows jsonb:='[]'::jsonb;
begin
 if not public.is_admin() then raise exception 'Not authorized to view customers' using errcode='42501'; end if;
 if v_segment not in ('all','frequent','one-time','inactive') then raise exception 'Invalid customer segment' using errcode='22023'; end if;
 if v_sort not in ('recent','spend','orders') then raise exception 'Invalid customer sort order' using errcode='22023'; end if;
 if p_start_date is not null then v_start:=((p_start_date at time zone 'Asia/Kuching')::date::timestamp at time zone 'Asia/Kuching'); end if;
 if p_end_date is not null then v_end:=(((p_end_date at time zone 'Asia/Kuching')::date+1)::timestamp at time zone 'Asia/Kuching'); end if;
 if v_start is not null and v_end is not null and v_end<=v_start then raise exception 'Invalid customer activity date range' using errcode='22023'; end if;

 with activity as (
  select case when nullif(btrim(o.customer_email),'') is not null then 'email:'||lower(btrim(o.customer_email))
   when nullif(btrim(o.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(o.customer_phone),'[[:space:]().-]','','g')
   else 'order:'||o.id::text end customer_key,
   o.customer_name name,o.customer_email email,o.customer_phone phone,o.created_at activity_at,
   (o.status='completed' and lower(coalesce(o.payment_status,''))='paid') paid,
   case when o.status='completed' and lower(coalesce(o.payment_status,''))='paid' then coalesce(o.subtotal,0) else 0 end spend
  from public.orders o
  union all
  select case when nullif(btrim(b.customer_email),'') is not null then 'email:'||lower(btrim(b.customer_email))
   when nullif(btrim(b.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(b.customer_phone),'[[:space:]().-]','','g')
   else 'bulk:'||b.id::text end,
   b.customer_name,b.customer_email,b.customer_phone,b.created_at,
   public.bulk_preparation_eligible(b.id),
   case when public.bulk_preparation_eligible(b.id) then coalesce(b.estimated_total,0) else 0 end
  from public.bulk_orders b
 ), scoped as (
  select * from activity where (v_start is null or activity_at>=v_start) and (v_end is null or activity_at<v_end)
 ), grouped as (
  select a.customer_key,
   (array_agg(a.name order by a.activity_at desc))[1] name,
   (array_agg(nullif(a.email,'') order by a.activity_at desc) filter(where nullif(a.email,'') is not null))[1] email,
   (array_agg(nullif(a.phone,'') order by a.activity_at desc) filter(where nullif(a.phone,'') is not null))[1] phone,
   count(*) filter(where a.paid)::integer order_count,
   coalesce(sum(a.spend),0)::numeric(12,2) total_spent,
   max(a.activity_at) last_activity_at,
   max(a.activity_at) filter(where a.paid) last_order_at
  from scoped a
  where v_search is null or lower(coalesce(a.name,'')) like '%'||v_search||'%' or lower(coalesce(a.email,'')) like '%'||v_search||'%' or lower(coalesce(a.phone,'')) like '%'||v_search||'%'
  group by a.customer_key
 ), segmented as (
  select g.*,case when g.order_count=0 or g.last_order_at<now()-interval '30 days' then 'inactive'
   when g.order_count>=2 then 'frequent' when g.order_count=1 then 'one-time' else 'inactive' end segment
  from grouped g
 ), filtered as (
  select * from segmented where v_segment='all' or segment=v_segment
 )
 select count(*)::int into v_count from filtered;

 with activity as (
  select case when nullif(btrim(o.customer_email),'') is not null then 'email:'||lower(btrim(o.customer_email))
   when nullif(btrim(o.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(o.customer_phone),'[[:space:]().-]','','g')
   else 'order:'||o.id::text end customer_key,o.customer_name name,o.customer_email email,o.customer_phone phone,o.created_at activity_at,
   (o.status='completed' and lower(coalesce(o.payment_status,''))='paid') paid,
   case when o.status='completed' and lower(coalesce(o.payment_status,''))='paid' then coalesce(o.subtotal,0) else 0 end spend
  from public.orders o
  union all
  select case when nullif(btrim(b.customer_email),'') is not null then 'email:'||lower(btrim(b.customer_email))
   when nullif(btrim(b.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(b.customer_phone),'[[:space:]().-]','','g')
   else 'bulk:'||b.id::text end,b.customer_name,b.customer_email,b.customer_phone,b.created_at,
   public.bulk_preparation_eligible(b.id),case when public.bulk_preparation_eligible(b.id) then coalesce(b.estimated_total,0) else 0 end
  from public.bulk_orders b
 ), scoped as (
  select * from activity where (v_start is null or activity_at>=v_start) and (v_end is null or activity_at<v_end)
 ), grouped as (
  select a.customer_key,(array_agg(a.name order by a.activity_at desc))[1] name,
   (array_agg(nullif(a.email,'') order by a.activity_at desc) filter(where nullif(a.email,'') is not null))[1] email,
   (array_agg(nullif(a.phone,'') order by a.activity_at desc) filter(where nullif(a.phone,'') is not null))[1] phone,
   count(*) filter(where a.paid)::int order_count,coalesce(sum(a.spend),0)::numeric(12,2) total_spent,
   max(a.activity_at) last_activity_at,max(a.activity_at) filter(where a.paid) last_order_at
  from scoped a where v_search is null or lower(coalesce(a.name,'')) like '%'||v_search||'%' or lower(coalesce(a.email,'')) like '%'||v_search||'%' or lower(coalesce(a.phone,'')) like '%'||v_search||'%'
  group by a.customer_key
 ), segmented as (
  select g.*,case when g.order_count=0 or g.last_order_at<now()-interval '30 days' then 'inactive' when g.order_count>=2 then 'frequent' when g.order_count=1 then 'one-time' else 'inactive' end segment from grouped g
 ), filtered as (select * from segmented where v_segment='all' or segment=v_segment)
 select coalesce(jsonb_agg(jsonb_build_object('customer_key',customer_key,'name',name,'email',email,'phone',phone,'order_count',order_count,'total_spent',total_spent,'last_order_at',last_order_at,'last_activity_at',last_activity_at,'segment',segment)
 order by case when v_sort='spend' then total_spent end desc nulls last,case when v_sort='orders' then order_count end desc nulls last,case when v_sort='recent' then last_activity_at end desc nulls last,customer_key
 ),'[]'::jsonb) into v_rows from (select * from filtered order by case when v_sort='spend' then total_spent end desc nulls last,case when v_sort='orders' then order_count end desc nulls last,case when v_sort='recent' then last_activity_at end desc nulls last,customer_key limit v_size offset (v_page-1)*v_size) page_rows;

 with paid_rows as (
  select case when nullif(btrim(o.customer_email),'') is not null then 'email:'||lower(btrim(o.customer_email)) when nullif(btrim(o.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(o.customer_phone),'[[:space:]().-]','','g') else 'order:'||o.id::text end customer_key,o.subtotal spend
  from public.orders o where o.status='completed' and lower(coalesce(o.payment_status,''))='paid' and (v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end)
  union all
  select case when nullif(btrim(b.customer_email),'') is not null then 'email:'||lower(btrim(b.customer_email)) when nullif(btrim(b.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(b.customer_phone),'[[:space:]().-]','','g') else 'bulk:'||b.id::text end,b.estimated_total
  from public.bulk_orders b where public.bulk_preparation_eligible(b.id) and (v_start is null or b.paid_at>=v_start) and (v_end is null or b.paid_at<v_end)
 ), matching as (
  select customer_key from (
   select case when nullif(btrim(o.customer_email),'') is not null then 'email:'||lower(btrim(o.customer_email)) when nullif(btrim(o.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(o.customer_phone),'[[:space:]().-]','','g') else 'order:'||o.id::text end customer_key,o.customer_name name,o.customer_email email,o.customer_phone phone
   from public.orders o where (v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end)
   union all
   select case when nullif(btrim(b.customer_email),'') is not null then 'email:'||lower(btrim(b.customer_email)) when nullif(btrim(b.customer_phone),'') is not null then 'phone:'||regexp_replace(btrim(b.customer_phone),'[[:space:]().-]','','g') else 'bulk:'||b.id::text end,b.customer_name,b.customer_email,b.customer_phone
   from public.bulk_orders b where (v_start is null or b.created_at>=v_start) and (v_end is null or b.created_at<v_end)
  ) x where v_search is null or lower(coalesce(name,'')) like '%'||v_search||'%' or lower(coalesce(email,'')) like '%'||v_search||'%' or lower(coalesce(phone,'')) like '%'||v_search||'%'
 )
 select count(*)::int,coalesce(sum(p.spend),0)::numeric(12,2) into v_orders,v_revenue from paid_rows p join matching m using(customer_key);

 return jsonb_build_object('page',v_page,'page_size',v_size,'total_count',v_count,'total_pages',case when v_count=0 then 0 else ceil(v_count::numeric/v_size)::int end,'total_orders',v_orders,'total_revenue',v_revenue,'customers',v_rows);
end $$;

create or replace function public.get_admin_customer_orders_with_bulk(p_customer_key text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_normal jsonb; v_bulk jsonb;
begin
 if not public.is_admin() then raise exception 'Not authorized to view customer orders' using errcode='42501'; end if;
 if p_customer_key is null or not (p_customer_key like 'email:%' or p_customer_key like 'phone:%' or p_customer_key like 'order:%' or p_customer_key like 'bulk:%') then raise exception 'Invalid customer key' using errcode='22023'; end if;
 if p_customer_key like 'bulk:%' then v_normal:='[]'::jsonb; else v_normal:=public.get_admin_customer_orders(p_customer_key); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',b.id,'order_number',b.request_number,'customer_name',b.customer_name,'customer_email',b.customer_email,'customer_phone',b.customer_phone,
  'subtotal',b.estimated_total,'total',b.estimated_total,'payment_method','ToyyibPay','payment_status',b.payment_status,
  'toyyibpay_bill_code',b.payment_bill_code,'payment_reference',b.payment_reference,'paid_at',b.paid_at,
  'pickup_mode','bulk','pickup_time',b.pickup_time,'pickup_date',b.pickup_date,
  'status',case when public.bulk_preparation_eligible(b.id) then 'completed' else b.status end,
  'created_at',b.created_at,'order_type','Bulk','items',coalesce((select jsonb_agg(jsonb_build_object('name',i.menu_item_name,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total,'options',coalesce(i.options,'{}'::jsonb)) order by i.created_at) from public.bulk_order_items i where i.bulk_order_id=b.id),'[]'::jsonb)
 ) order by b.created_at desc),'[]'::jsonb) into v_bulk
 from public.bulk_orders b
 where case when p_customer_key like 'email:%' then 'email:'||lower(btrim(b.customer_email))=p_customer_key when p_customer_key like 'phone:%' then 'phone:'||regexp_replace(btrim(b.customer_phone),'[[:space:]().-]','','g')=p_customer_key when p_customer_key like 'bulk:%' then 'bulk:'||b.id::text=p_customer_key else false end;
 return (coalesce(v_normal,'[]'::jsonb)||coalesce(v_bulk,'[]'::jsonb));
end $$;
grant execute on function public.get_admin_customers_with_bulk(integer,integer,text,timestamptz,timestamptz,text,text) to authenticated;
grant execute on function public.get_admin_customer_orders_with_bulk(text) to authenticated;
notify pgrst,'reload schema';
commit;
