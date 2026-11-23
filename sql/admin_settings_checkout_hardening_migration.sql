-- Admin settings, storefront availability, and checkout enforcement.
begin;
alter table public.admin_settings enable row level security;
drop policy if exists admin_settings_admin_all on public.admin_settings;
create policy admin_settings_admin_all on public.admin_settings
for all to authenticated
using (public.is_admin())
with check (public.is_admin());
revoke all on table public.admin_settings from anon,public;
grant select,insert,update,delete on table public.admin_settings to authenticated;

create or replace function public.get_public_order_settings()
returns jsonb
language sql
stable
security definer
set search_path=pg_catalog,public
as $$
 select jsonb_build_object(
   'orders',coalesce((select jsonb_build_object(
      'enableASAP',coalesce((setting_value->>'enableASAP')::boolean,true),
      'enableScheduled',coalesce((setting_value->>'enableScheduled')::boolean,true),
      'minLead',greatest(coalesce((setting_value->>'minLead')::integer,60),0),
      'maxAdvance',greatest(coalesce((setting_value->>'maxAdvance')::integer,7),1),
      'maxPerSlot',greatest(coalesce((setting_value->>'maxPerSlot')::integer,10),1)
    ) from public.admin_settings where setting_key='orders'),
    '{"enableASAP":true,"enableScheduled":true,"minLead":60,"maxAdvance":7,"maxPerSlot":10}'::jsonb),
   'hours',coalesce((select setting_value from public.admin_settings where setting_key='hours'),'[]'::jsonb),
   'storefront',coalesce((select jsonb_build_object(
      'status',coalesce(setting_value->>'status','open'),
      'pauseMessage',coalesce(setting_value->>'pauseMessage','')
    ) from public.admin_settings where setting_key='storefront'),'{"status":"open","pauseMessage":""}'::jsonb),
   'cafe',coalesce((select jsonb_build_object(
      'name',coalesce(setting_value->>'name','M Coffee'),
      'tagline',coalesce(setting_value->>'tagline',''),
      'address',coalesce(setting_value->>'address',''),
      'phone',coalesce(setting_value->>'phone',''),
      'email',coalesce(setting_value->>'email','')
    ) from public.admin_settings where setting_key='cafe'),'{}'::jsonb)
 );
$$;
create or replace function public.get_public_store_settings()
returns jsonb
language sql
stable
security definer
set search_path=pg_catalog,public
as $$
 select jsonb_build_object(
   'cafe',coalesce((select jsonb_build_object(
      'name',coalesce(setting_value->>'name','M Coffee'),
      'tagline',coalesce(setting_value->>'tagline',''),
      'address',coalesce(setting_value->>'address',''),
      'phone',coalesce(setting_value->>'phone',''),
      'email',coalesce(setting_value->>'email','')
    ) from public.admin_settings where setting_key='cafe'),'{}'::jsonb),
   'storefront',coalesce((select jsonb_build_object(
      'status',coalesce(setting_value->>'status','open'),
      'pauseMessage',coalesce(setting_value->>'pauseMessage','')
    ) from public.admin_settings where setting_key='storefront'),'{"status":"open","pauseMessage":""}'::jsonb),
   'hours',coalesce((select setting_value from public.admin_settings where setting_key='hours'),'[]'::jsonb)
 );
$$;
create or replace function public.get_public_pickup_slots(p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public
as $$
declare
 v_settings jsonb;
 v_hours jsonb;
 v_storefront jsonb;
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
 v_today date;
 v_day text;
begin
 if p_date is null then raise exception 'Pickup date is required'; end if;
 v_settings:=coalesce((select setting_value from public.admin_settings where setting_key='orders'),'{}'::jsonb);
 v_hours:=coalesce((select setting_value from public.admin_settings where setting_key='hours'),'[]'::jsonb);
 v_storefront:=coalesce((select setting_value from public.admin_settings where setting_key='storefront'),'{}'::jsonb);
 if v_storefront->>'status'='paused' then return '[]'::jsonb; end if;
 if not coalesce((v_settings->>'enableScheduled')::boolean,true) then return '[]'::jsonb; end if;
 v_today:=(now() at time zone 'Asia/Kuching')::date;
 v_min_lead:=greatest(coalesce((v_settings->>'minLead')::integer,60),0);
 v_max_advance:=greatest(coalesce((v_settings->>'maxAdvance')::integer,7),1);
 if p_date<v_today or p_date>v_today+v_max_advance then return '[]'::jsonb; end if;
 v_day:=trim(to_char(p_date,'FMDay'));
 select h into v_row from jsonb_array_elements(v_hours) h where h->>'day'=v_day limit 1;
 if v_row is null or coalesce((v_row->>'open')::boolean,false)=false then return '[]'::jsonb; end if;
 v_open:=(v_row->>'from')::time;
 v_close:=(v_row->>'to')::time;
 v_max:=greatest(coalesce((v_settings->>'maxPerSlot')::integer,10),1);
 v_slot:=v_open;
 while v_slot<v_close loop
   v_slot_timestamp:=(p_date+v_slot) at time zone 'Asia/Kuching';
   select count(*) into v_count from public.orders o
   where o.pickup_mode='schedule' and o.status in ('queued','preparing','ready')
     and o.payment_status in ('pending','paid')
     and date_trunc('minute',o.pickup_time)=date_trunc('minute',v_slot_timestamp);
   if v_slot_timestamp>=now()+make_interval(mins=>v_min_lead) and v_count<v_max then
     v_slots:=v_slots||jsonb_build_array(jsonb_build_object('time',to_char(v_slot,'HH24:MI'),'remaining',v_max-v_count));
   end if;
   v_slot:=v_slot+interval '30 minutes';
 end loop;
 return v_slots;
end;
$$;
create or replace function public.sync_admin_profile(p_display_name text,p_email text)
returns void
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
 v_employee_id text;
begin
 if not public.is_admin() then raise exception 'Only Owner/Admin accounts can update the admin profile' using errcode='42501'; end if;
 if nullif(btrim(p_display_name),'') is null then raise exception 'Display name is required'; end if;
 if p_email is null or lower(btrim(p_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'A valid email address is required'; end if;
 select e.id into v_employee_id
 from public.employees e
 where lower(e.role) in ('admin','owner')
   and (e.auth_id=auth.uid() or lower(e.email)=lower(coalesce(auth.jwt()->>'email','')))
 order by (e.auth_id=auth.uid()) desc
 limit 1
 for update;
 if v_employee_id is null then raise exception 'Linked admin employee record was not found' using errcode='P0002'; end if;
 update public.employees
 set name=btrim(p_display_name),email=lower(btrim(p_email)),
     auth_id=coalesce(auth_id,auth.uid()),updated_at=now(),updated_by=auth.uid()
 where id=v_employee_id;
end;
$$;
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
 v_storefront jsonb;
 v_open time;
 v_close time;
 v_today date;
 v_max_date date;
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
 select setting_value into v_storefront from public.admin_settings where setting_key='storefront';
 v_storefront:=coalesce(v_storefront,'{}'::jsonb);
 v_require_approval:=coalesce((v_order_settings->>'requireApproval')::boolean,true);

 if v_storefront->>'status'='paused' then
   raise exception '%',coalesce(nullif(btrim(v_storefront->>'pauseMessage'),''),'Online ordering is temporarily paused. Please check back soon.');
 end if;
 if not coalesce((v_order_settings->>'enableASAP')::boolean,true)
    and not coalesce((v_order_settings->>'enableScheduled')::boolean,true) then
   raise exception 'Online ordering is currently unavailable';
 end if;

 if p_pickup_mode='asap' then
   if not coalesce((v_order_settings->>'enableASAP')::boolean,true) then raise exception 'ASAP pickup is currently disabled'; end if;
   v_local_pickup:=now() at time zone 'Asia/Kuching';
   v_day:=trim(to_char(v_local_pickup,'FMDay'));
   select h into v_hours_row from jsonb_array_elements(v_hours) h where h->>'day'=v_day limit 1;
   if v_hours_row is null or coalesce((v_hours_row->>'open')::boolean,false)=false then raise exception 'M Coffee is closed today'; end if;
   v_open:=(v_hours_row->>'from')::time;
   v_close:=(v_hours_row->>'to')::time;
   if v_hours_row is null or coalesce((v_hours_row->>'open')::boolean,false)=false
      or v_local_pickup::time < v_open
      or v_local_pickup::time >= v_close then
     raise exception 'M Coffee is currently outside its operating hours';
   end if;
 elsif p_pickup_mode='schedule' then
   if not coalesce((v_order_settings->>'enableScheduled')::boolean,true) then raise exception 'Scheduled pickup is currently disabled'; end if;
   if p_pickup_time is null then raise exception 'Choose a scheduled pickup date and time'; end if;
   if p_pickup_time < now()+make_interval(mins=>greatest(coalesce((v_order_settings->>'minLead')::integer,60),0)) then
     raise exception 'Scheduled pickup must be at least % minutes from now',greatest(coalesce((v_order_settings->>'minLead')::integer,60),0);
   end if;
   v_today:=(now() at time zone 'Asia/Kuching')::date;
   v_max_date:=v_today+greatest(coalesce((v_order_settings->>'maxAdvance')::integer,7),1);
   if (p_pickup_time at time zone 'Asia/Kuching')::date < v_today
      or (p_pickup_time at time zone 'Asia/Kuching')::date > v_max_date then
     raise exception 'Scheduled pickup is outside the allowed booking window';
   end if;
   v_local_pickup:=p_pickup_time at time zone 'Asia/Kuching';
   v_day:=trim(to_char(v_local_pickup,'FMDay'));
   select h into v_hours_row from jsonb_array_elements(v_hours) h where h->>'day'=v_day limit 1;
   if v_hours_row is null or coalesce((v_hours_row->>'open')::boolean,false)=false then raise exception 'M Coffee is closed on the selected day'; end if;
   v_open:=(v_hours_row->>'from')::time;
   v_close:=(v_hours_row->>'to')::time;
   if extract(second from v_local_pickup)<>0
      or mod(extract(epoch from (v_local_pickup::time-v_open))::integer,1800)<>0 then
     raise exception 'Choose one of the available 30-minute pickup slots';
   end if;
   if v_local_pickup::time < v_open or v_local_pickup::time >= v_close then
     raise exception 'Selected pickup time is outside operating hours';
   end if;
   perform pg_advisory_xact_lock(hashtextextended('mcoffee-pickup:'||date_trunc('minute',p_pickup_time)::text,0));
   select count(*) into v_slot_count from public.orders o
   where o.pickup_mode='schedule' and o.status in ('queued','preparing','ready')
     and o.payment_status in ('pending','paid')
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
$function$;

create or replace function public.get_dashboard_sales_goal_details()
returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public
as $$
declare
 v_value jsonb;
 v_updated_at timestamptz;
begin
 if not public.is_admin() then raise exception 'Only active administrators can view the sales goal' using errcode='42501'; end if;
 select setting_value,updated_at into v_value,v_updated_at
 from public.store_settings where setting_key='daily_sales_goal';
 return jsonb_build_object(
   'goal',coalesce((v_value->>'goal')::numeric,1500),
   'updated_at',v_updated_at
 );
end;
$$;

revoke all on function public.get_public_order_settings() from public;
revoke all on function public.get_public_pickup_slots(date) from public;
revoke all on function public.get_public_store_settings() from public;
revoke all on function public.sync_admin_profile(text,text) from public,anon;
revoke all on function public.get_dashboard_sales_goal_details() from public,anon;
grant execute on function public.get_public_order_settings() to anon,authenticated;
grant execute on function public.get_public_pickup_slots(date) to anon,authenticated;
grant execute on function public.get_public_store_settings() to anon,authenticated;
grant execute on function public.sync_admin_profile(text,text) to authenticated;
grant execute on function public.get_dashboard_sales_goal_details() to authenticated;

commit;
notify pgrst,'reload schema';
