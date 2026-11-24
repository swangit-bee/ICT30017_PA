-- M Coffee menu management hardening.
begin;

alter table public.menu
  add column if not exists is_archived boolean not null default false,
  add column if not exists available_hot boolean,
  add column if not exists available_cold boolean,
  add column if not exists available_blended boolean;

update public.menu
set is_archived=coalesce(is_archived,false),
    available=coalesce(available,true),
    available_hot=coalesce(available_hot,coalesce(price_hot,0)>0),
    available_cold=coalesce(available_cold,coalesce(price_cold,0)>0),
    available_blended=coalesce(available_blended,coalesce(price_blended,0)>0);

alter table public.menu
  alter column available set default true,
  alter column available set not null,
  alter column available_hot set default true,
  alter column available_hot set not null,
  alter column available_cold set default true,
  alter column available_cold set not null,
  alter column available_blended set default true,
  alter column available_blended set not null;

alter table public.menu drop constraint if exists menu_enabled_variant_prices_check;
alter table public.menu add constraint menu_enabled_variant_prices_check check (
  (not available_hot or coalesce(price_hot,0)>0)
  and (not available_cold or coalesce(price_cold,0)>0)
  and (not available_blended or coalesce(price_blended,0)>0)
  and (
    (available_hot and coalesce(price_hot,0)>0)
    or (available_cold and coalesce(price_cold,0)>0)
    or (available_blended and coalesce(price_blended,0)>0)
  )
);

create index if not exists idx_menu_active_category_name
  on public.menu(category,name) where is_archived=false;
create index if not exists idx_menu_sold_out_active
  on public.menu(id) where is_archived=false and available=false;

create or replace function public.is_menu_staff()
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
      and lower(coalesce(e.role,''))='staff'
      and lower(coalesce(e.status,'active')) in ('active','approved')
      and coalesce(e.dashboard_access,false)=true
  );
$function$;

create or replace function public.enforce_staff_menu_update_fields()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $function$
begin
  if public.is_admin() then
    return new;
  end if;
  if not public.is_menu_staff() then
    raise exception 'Menu update requires Owner/Admin or authorized dashboard staff'
      using errcode='42501';
  end if;
  if coalesce(old.is_archived,false) then
    raise exception 'Archived menu items can only be restored by Owner/Admin'
      using errcode='42501';
  end if;
  if (to_jsonb(old)-'available'-'available_hot'-'available_cold'-'available_blended'-'updated_at')
     is distinct from
     (to_jsonb(new)-'available'-'available_hot'-'available_cold'-'available_blended'-'updated_at') then
    raise exception 'Staff can update only global or Hot/Cold/Blended availability'
      using errcode='42501';
  end if;
  return new;
end;
$function$;

drop policy if exists menu_update_active_staff_or_admin on public.menu;
create policy menu_update_active_staff_or_admin on public.menu
for update to authenticated
using (public.is_admin() or public.is_menu_staff())
with check (public.is_admin() or public.is_menu_staff());

drop policy if exists menu_insert_admin on public.menu;
create policy menu_insert_admin on public.menu
for insert to authenticated
with check (public.is_admin());

drop policy if exists menu_delete_admin on public.menu;
create policy menu_delete_admin on public.menu
for delete to authenticated
using (public.is_admin());

revoke all on function public.is_menu_staff() from public,anon;
grant execute on function public.is_menu_staff() to authenticated;

CREATE OR REPLACE FUNCTION public.get_dashboard_operational_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_start timestamptz := ((now() at time zone 'Asia/Kuching')::date::timestamp at time zone 'Asia/Kuching');
  v_end timestamptz := (((now() at time zone 'Asia/Kuching')::date+1)::timestamp at time zone 'Asia/Kuching');
  v_role text; v_dashboard_access boolean; v_counts jsonb; v_oldest integer; v_sold_out integer;
begin
  select lower(coalesce(e.role,'')),coalesce(e.dashboard_access,false)
  into v_role,v_dashboard_access from public.employees e
  where (e.auth_id=auth.uid() or lower(coalesce(e.email,''))=lower(coalesce(auth.jwt()->>'email','')) or e.id::text=auth.uid()::text)
    and lower(coalesce(e.status,'active')) in ('active','approved')
  order by case when e.auth_id=auth.uid() then 0 else 1 end limit 1;
  if v_role is null or not (v_role='admin' or v_dashboard_access) then
    raise exception 'Dashboard access is not enabled for this account' using errcode='42501';
  end if;
  select jsonb_build_object(
    'queued',count(*) filter(where o.status='queued'),
    'preparing',count(*) filter(where o.status='preparing'),
    'ready',count(*) filter(where o.status='ready')
  ) into v_counts
  from public.orders o where o.created_at>=v_start and o.created_at<v_end and o.status in ('queued','preparing','ready');
  select greatest(floor(extract(epoch from(now()-min(o.created_at)))/60),0)::integer into v_oldest
  from public.orders o where o.created_at>=v_start and o.created_at<v_end and o.status in ('queued','preparing','ready');
  select count(*)::integer into v_sold_out from public.menu m where coalesce(m.is_archived,false)=false and coalesce(m.available,false)=false;
  return jsonb_build_object(
    'status_counts',coalesce(v_counts,'{"queued":0,"preparing":0,"ready":0}'::jsonb),
    'oldest_wait_minutes',v_oldest,'sold_out_count',coalesce(v_sold_out,0),'report_timezone','Asia/Kuching'
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.create_customer_order(p_customer_name text, p_customer_email text, p_customer_phone text, p_pickup_mode text, p_pickup_time timestamp with time zone, p_payment_method text, p_payment_details jsonb, p_items jsonb)
 RETURNS TABLE(order_id bigint, order_number text, queue_number integer, tracking_token text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 v_order_id bigint;
 v_subtotal numeric(10,2):=0;
 v_tax numeric(10,2):=0;
 v_total numeric(10,2):=0;
 v_item jsonb;
 v_options jsonb;
 v_menu_id text;
 v_addon_id text;
 v_name text;
 v_temp text;
 v_qty integer;
 v_base_price numeric(10,2);
 v_addon_price numeric(10,2);
 v_unit_price numeric(10,2);
 v_line_total numeric(10,2);
 v_item_count integer:=0;
 v_estimated_minutes integer:=5;
 v_order_settings jsonb;
 v_hours jsonb;
 v_hours_row jsonb;
 v_local_pickup timestamp;
 v_day text;
 v_require_approval boolean:=true;
 v_enabled boolean;
 v_slot_count integer;
 v_addon_ids jsonb;
 v_addon_names jsonb;
 v_addon_name text;
begin
 if nullif(btrim(p_customer_name),'') is null then raise exception 'Customer name is required'; end if;
 if p_customer_email is null or btrim(p_customer_email)='' or position('@' in p_customer_email)=0 then raise exception 'A valid customer email is required'; end if;
 if p_customer_phone is null or btrim(p_customer_phone)='' or length(regexp_replace(p_customer_phone,'[^0-9]','','g')) not between 9 and 12 then raise exception 'Enter a valid customer phone number'; end if;
 if lower(coalesce(p_payment_method,'')) not in ('fpx','ewallet') then raise exception 'Choose a supported payment method'; end if;
 if lower(p_payment_method)='fpx' and nullif(btrim(p_payment_details->>'bank'),'') is null then raise exception 'Choose a bank for FPX payment'; end if;
 if lower(p_payment_method)='ewallet' and nullif(btrim(p_payment_details->>'ewallet'),'') is null then raise exception 'Choose an e-wallet'; end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'At least one cart item is required'; end if;

 select setting_value into v_order_settings from public.admin_settings where setting_key='orders';
 select setting_value into v_hours from public.admin_settings where setting_key='hours';
 v_order_settings:=coalesce(v_order_settings,'{}'::jsonb);
 v_hours:=coalesce(v_hours,'[]'::jsonb);
 v_require_approval:=coalesce((v_order_settings->>'requireApproval')::boolean,true);

 if p_pickup_mode='asap' then
   if not coalesce((v_order_settings->>'enableASAP')::boolean,true) then raise exception 'ASAP pickup is currently disabled'; end if;
   v_local_pickup:=now() at time zone 'Asia/Kuching';
   v_day:=trim(to_char(v_local_pickup,'FMDay'));
   select h into v_hours_row from jsonb_array_elements(v_hours) h where h->>'day'=v_day limit 1;
   if v_hours_row is null or coalesce((v_hours_row->>'open')::boolean,false)=false
      or v_local_pickup::time < (v_hours_row->>'from')::time
      or v_local_pickup::time >= (v_hours_row->>'to')::time then
     raise exception 'M Coffee is currently outside its operating hours';
   end if;
 elsif p_pickup_mode='schedule' then
   if not coalesce((v_order_settings->>'enableScheduled')::boolean,true) then raise exception 'Scheduled pickup is currently disabled'; end if;
   if p_pickup_time is null then raise exception 'Choose a scheduled pickup date and time'; end if;
   if extract(minute from (p_pickup_time at time zone 'Asia/Kuching'))::integer % 30 <> 0 or extract(second from (p_pickup_time at time zone 'Asia/Kuching')) <> 0 then raise exception 'Scheduled pickup must use a 30-minute slot'; end if;
   if p_pickup_time < now()+make_interval(mins=>greatest(coalesce((v_order_settings->>'minLead')::integer,60),0)) then
     raise exception 'Scheduled pickup must be at least % minutes from now',greatest(coalesce((v_order_settings->>'minLead')::integer,60),0);
   end if;
   if p_pickup_time > now()+make_interval(days=>greatest(coalesce((v_order_settings->>'maxAdvance')::integer,7),1)) then
     raise exception 'Scheduled pickup is outside the allowed booking window';
   end if;
   v_local_pickup:=p_pickup_time at time zone 'Asia/Kuching';
   v_day:=trim(to_char(v_local_pickup,'FMDay'));
   select h into v_hours_row from jsonb_array_elements(v_hours) h where h->>'day'=v_day limit 1;
   if v_hours_row is null or coalesce((v_hours_row->>'open')::boolean,false)=false then raise exception 'M Coffee is closed on the selected day'; end if;
   if v_local_pickup::time < (v_hours_row->>'from')::time or v_local_pickup::time >= (v_hours_row->>'to')::time then
     raise exception 'Selected pickup time is outside operating hours';
   end if;
   select count(*) into v_slot_count from public.orders o
   where o.pickup_mode='schedule' and o.status in ('queued','preparing','ready')
     and date_trunc('minute',o.pickup_time)=date_trunc('minute',p_pickup_time);
   if v_slot_count >= greatest(coalesce((v_order_settings->>'maxPerSlot')::integer,10),1) then raise exception 'This pickup slot is full. Choose another time'; end if;
 else
   raise exception 'Invalid pickup mode';
 end if;

 for v_item in select value from jsonb_array_elements(p_items)
 loop
   v_menu_id:=nullif(btrim(v_item->>'menu_item_id'),'');
   if v_menu_id is null then raise exception 'A valid menu item is required for every cart item'; end if;
   v_qty:=coalesce((v_item->>'quantity')::integer,1);
   if v_qty<1 or v_qty>50 then raise exception 'Item quantity must be between 1 and 50'; end if;
   v_temp:=lower(coalesce(v_item->'options'->>'temperature',''));
   select m.name,
     case
       when v_temp='hot' then case when m.available_hot then m.price_hot end
       when v_temp='cold' then case when m.available_cold then m.price_cold end
       when v_temp='blended' then case when m.available_blended then m.price_blended end
       else coalesce(
         case when m.available_cold then nullif(m.price_cold,0) end,
         case when m.available_hot then nullif(m.price_hot,0) end,
         case when m.available_blended then nullif(m.price_blended,0) end
       )
     end
   into v_name,v_base_price
   from public.menu m where m.id=v_menu_id and m.category<>'Add On' and m.available=true and coalesce(m.is_archived,false)=false;
   if not found or v_base_price is null or v_base_price<=0 then raise exception 'Menu item % is unavailable or has no valid price',v_menu_id; end if;

   v_addon_ids:=coalesce(v_item->'options'->'addon_ids','[]'::jsonb);
   if jsonb_typeof(v_addon_ids)<>'array' then raise exception 'Invalid add-on selection'; end if;
   v_addon_price:=0;
   v_addon_names:='[]'::jsonb;
   for v_addon_id in select jsonb_array_elements_text(v_addon_ids)
   loop
     select m.name,
       case when lower(m.name)='fresh milk' then 0
       else coalesce(nullif(m.price_cold,0),nullif(m.price_hot,0),nullif(m.price_blended,0),0) end
     into v_addon_name,v_unit_price
     from public.menu m where m.id=v_addon_id and m.category='Add On' and m.available=true and coalesce(m.is_archived,false)=false;
     if not found then raise exception 'Selected add-on % is unavailable',v_addon_id; end if;
     v_addon_price:=v_addon_price+coalesce(v_unit_price,0);
     v_addon_names:=v_addon_names||jsonb_build_array(v_addon_name);
   end loop;
   v_unit_price:=round(v_base_price+v_addon_price,2);
   v_line_total:=round(v_unit_price*v_qty,2);
   v_subtotal:=v_subtotal+v_line_total;
   v_item_count:=v_item_count+v_qty;
 end loop;

 v_subtotal:=round(v_subtotal,2);
 v_total:=round(v_subtotal+v_tax,2);
 v_estimated_minutes:=greatest(5,v_item_count*5);

 insert into public.orders(customer_name,customer_email,customer_phone,subtotal,tax,total,
   payment_method,payment_details,pickup_mode,pickup_time,status,estimated_minutes,estimated_ready_at)
 values(btrim(p_customer_name),lower(btrim(p_customer_email)),btrim(p_customer_phone),v_subtotal,v_tax,v_total,
   nullif(btrim(p_payment_method),''),coalesce(p_payment_details,'{}'::jsonb),
   p_pickup_mode,case when p_pickup_mode='schedule' then p_pickup_time else null end,
   case when v_require_approval then 'queued'::public.order_status else 'preparing'::public.order_status end,
   v_estimated_minutes,now()+make_interval(mins=>v_estimated_minutes))
 returning id into v_order_id;

 for v_item in select value from jsonb_array_elements(p_items)
 loop
   v_menu_id:=nullif(btrim(v_item->>'menu_item_id'),'');
   v_qty:=coalesce((v_item->>'quantity')::integer,1);
   v_temp:=lower(coalesce(v_item->'options'->>'temperature',''));
   select m.name,
     case when v_temp='hot' then case when m.available_hot then m.price_hot end
       when v_temp='cold' then case when m.available_cold then m.price_cold end
       when v_temp='blended' then case when m.available_blended then m.price_blended end
       else coalesce(case when m.available_cold then nullif(m.price_cold,0) end,
         case when m.available_hot then nullif(m.price_hot,0) end,
         case when m.available_blended then nullif(m.price_blended,0) end) end
   into v_name,v_base_price from public.menu m where m.id=v_menu_id and m.category<>'Add On' and m.available=true and coalesce(m.is_archived,false)=false;
   v_addon_ids:=coalesce(v_item->'options'->'addon_ids','[]'::jsonb);
   v_addon_price:=0; v_addon_names:='[]'::jsonb;
   for v_addon_id in select jsonb_array_elements_text(v_addon_ids)
   loop
     select m.name,case when lower(m.name)='fresh milk' then 0 else coalesce(nullif(m.price_cold,0),nullif(m.price_hot,0),nullif(m.price_blended,0),0) end
     into v_addon_name,v_unit_price from public.menu m where m.id=v_addon_id and m.category='Add On' and m.available=true and coalesce(m.is_archived,false)=false;
     v_addon_price:=v_addon_price+coalesce(v_unit_price,0);
     v_addon_names:=v_addon_names||jsonb_build_array(v_addon_name);
   end loop;
   v_unit_price:=round(v_base_price+v_addon_price,2);
   v_line_total:=round(v_unit_price*v_qty,2);
   v_options:=coalesce(v_item->'options','{}'::jsonb)||jsonb_build_object('addon_ids',v_addon_ids,'addons',v_addon_names);
   insert into public.order_items(order_id,menu_item_id,name,unit_price,quantity,line_total,options)
   values(v_order_id,v_menu_id,v_name,v_unit_price,v_qty,v_line_total,v_options);
 end loop;

 insert into public.order_status_history(order_id,status,note,changed_by)
 values(v_order_id,case when v_require_approval then 'queued'::public.order_status else 'preparing'::public.order_status end,
   case when v_require_approval then 'Order placed; awaiting staff approval' else 'Order auto-approved by cafe settings' end,auth.uid());

 return query select o.id,o.order_number,o.queue_number,o.tracking_token from public.orders o where o.id=v_order_id;
end;
$function$
;

commit;
notify pgrst,'reload schema';
