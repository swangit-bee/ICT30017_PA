-- Order management hardening: payment gating, date-scoped history, role permissions,
-- optimistic status transitions, admin-only cancellation/rescheduling/reverts.
begin;

alter table public.orders
  add column if not exists payment_status text,
  add column if not exists toyyibpay_bill_code text,
  add column if not exists payment_reference text,
  add column if not exists paid_at timestamptz;

-- Existing records predate payment tracking. Preserve them as paid; new orders default pending
-- until the trusted payment provider callback records successful settlement.
update public.orders
set payment_status=case
  when status in ('completed','cancelled') then 'paid'
  else 'pending'
end
where payment_status is null;
alter table public.orders
  alter column payment_status set default 'pending',
  alter column payment_status set not null;
alter table public.orders drop constraint if exists orders_payment_status_check;
alter table public.orders add constraint orders_payment_status_check
  check (payment_status in ('pending','paid','failed','expired','refunded'));

create index if not exists idx_orders_status_payment_created
  on public.orders(status,payment_status,created_at desc);
create index if not exists idx_orders_payment_bill_code
  on public.orders(toyyibpay_bill_code) where toyyibpay_bill_code is not null;

-- Owner/Admin helper for order-only operations. Keep it non-callable by API roles.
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

create or replace function public.admin_revert_order_status(
  p_order_id bigint,
  p_expected_current_status public.order_status,
  p_note text default null
)
returns table(id bigint,status public.order_status,updated_at timestamptz)
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $function$
declare v_current public.order_status; v_previous public.order_status;
begin
  if not public.is_order_admin() then raise exception 'Only Owner/Admin can revert order status' using errcode='42501'; end if;
  select o.status into v_current from public.orders o where o.id=p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_current is distinct from p_expected_current_status then
    raise exception 'Order status changed. Refresh the order before reverting.' using errcode='40001';
  end if;
  v_previous:=case v_current
    when 'preparing' then 'queued'::public.order_status
    when 'ready' then 'preparing'::public.order_status
    when 'completed' then 'ready'::public.order_status
    else null
  end;
  if v_previous is null then raise exception 'This order status cannot be reverted'; end if;
  update public.orders o set status=v_previous,updated_by=auth.uid(),updated_at=now() where o.id=p_order_id;
  insert into public.order_status_history(order_id,status,note,changed_by)
  values(p_order_id,v_previous,coalesce(nullif(btrim(p_note),''),'Status reverted by Owner/Admin'),auth.uid());
  return query select o.id,o.status,o.updated_at from public.orders o where o.id=p_order_id;
end;
$function$;

-- Disable legacy overloads that bypass dashboard_access and optimistic concurrency.
revoke all on function public.get_staff_orders() from public,anon,authenticated;
revoke all on function public.set_order_status(bigint,public.order_status,text) from public,anon,authenticated;
create or replace function public.admin_reschedule_order(
  p_order_id bigint,
  p_pickup_time timestamptz,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $function$
declare
  v_status public.order_status;
  v_hours jsonb;
  v_hours_row jsonb;
  v_local timestamp;
  v_max integer;
  v_count integer;
  v_day text;
begin
  if not public.is_order_admin() then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_pickup_time is null or p_pickup_time<=now() then
    raise exception 'Choose a future pickup time';
  end if;
  v_local:=p_pickup_time at time zone 'Asia/Kuching';
  if extract(minute from v_local)::integer % 30 <> 0 or extract(second from v_local) <> 0 then
    raise exception 'Choose a 30-minute pickup slot';
  end if;
  select setting_value into v_hours from public.admin_settings where setting_key='hours';
  v_day:=trim(to_char(v_local,'FMDay'));
  select h into v_hours_row from jsonb_array_elements(coalesce(v_hours,'[]'::jsonb)) h
  where h->>'day'=v_day limit 1;
  if v_hours_row is null or coalesce((v_hours_row->>'open')::boolean,false)=false then
    raise exception 'M Coffee is closed on the selected day';
  end if;
  if v_local::time < (v_hours_row->>'from')::time or v_local::time >= (v_hours_row->>'to')::time then
    raise exception 'Pickup time is outside operating hours';
  end if;
  select greatest(coalesce((setting_value->>'maxPerSlot')::integer,10),1)
  into v_max from public.admin_settings where setting_key='orders';
  select count(*) into v_count from public.orders o
  where o.id<>p_order_id and o.pickup_mode='schedule'
    and o.status in ('queued','preparing','ready') and o.payment_status='paid'
    and date_trunc('minute',o.pickup_time)=date_trunc('minute',p_pickup_time);
  if v_count>=coalesce(v_max,10) then raise exception 'Selected pickup slot is full'; end if;
  select status into v_status from public.orders where id=p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_status in ('completed','cancelled') then
    raise exception 'Completed or cancelled orders cannot be rescheduled';
  end if;
  update public.orders set pickup_mode='schedule',pickup_time=p_pickup_time,
    updated_by=auth.uid(),updated_at=now() where id=p_order_id;
  insert into public.order_status_history(order_id,status,note,changed_by)
  values(p_order_id,v_status,coalesce(nullif(btrim(p_note),''),'Pickup time rescheduled'),auth.uid());
end;
$function$;

revoke all on function public.is_order_admin() from public,anon,authenticated;
revoke all on function public.admin_reschedule_order(bigint,timestamptz,text) from public,anon;
grant execute on function public.admin_reschedule_order(bigint,timestamptz,text) to authenticated;
revoke all on function public.get_staff_orders(integer,integer,text,text,date,date) from public,anon;
grant execute on function public.get_staff_orders(integer,integer,text,text,date,date) to authenticated;
revoke all on function public.set_order_status(bigint,public.order_status,text,public.order_status) from public,anon;
grant execute on function public.set_order_status(bigint,public.order_status,text,public.order_status) to authenticated;
revoke all on function public.admin_revert_order_status(bigint,public.order_status,text) from public,anon;
grant execute on function public.admin_revert_order_status(bigint,public.order_status,text) to authenticated;

commit;
notify pgrst,'reload schema';
