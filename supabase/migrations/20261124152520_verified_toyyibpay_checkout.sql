-- Payment stage: service-only ToyyibPay ledger and settlement.
-- One bill per order; a failed payment can retry on the same bill.
-- Ambiguous bill creation is deliberately not retried automatically.
-- Existing historical paid orders are not rewritten or reclassified.
create table public.normal_payment_attempts (
 id uuid primary key default gen_random_uuid(),
 order_id bigint not null unique references public.orders(id) on delete restrict,
 external_reference text not null unique,
 bill_code text unique,
 amount numeric(12,2) not null check(amount >= 1),
 gateway_environment text not null check(gateway_environment in ('sandbox','production')),
 status text not null default 'creating' check(status in ('creating','pending','failed','paid')),
 gateway_reference text,
 gateway_payload jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 paid_at timestamptz
);
alter table public.normal_payment_attempts enable row level security;
revoke all on public.normal_payment_attempts from public, anon, authenticated;
grant select,insert,update on public.normal_payment_attempts to service_role;

-- Existing bulk ledger is reused. Refuse duplicate reservations rather than
-- silently deleting or consolidating previously created payment attempts.
alter table public.bulk_payment_attempts alter column bill_code drop not null;
alter table public.bulk_payment_attempts add column gateway_environment text
 check(gateway_environment in ('sandbox','production'));
alter table public.bulk_payment_attempts drop constraint bulk_payment_attempts_status_check;
alter table public.bulk_payment_attempts add constraint bulk_payment_attempts_status_check
 check(status in ('creating','pending','failed','paid'));
create unique index bulk_payment_attempts_one_bill_per_order on public.bulk_payment_attempts(bulk_order_id);
revoke all on public.bulk_payment_attempts from public,anon,authenticated;
grant select,insert,update on public.bulk_payment_attempts to service_role;

-- Staff may see only paid orders; owner/admin retain unpaid-order visibility.
alter policy orders_staff_admin_select on public.orders using
 (public.is_admin() or (public.is_staff() and payment_status='paid'));
alter policy order_items_staff_admin_select on public.order_items using
 (public.is_admin() or (public.is_staff() and exists
   (select 1 from public.orders o where o.id=order_items.order_id and o.payment_status='paid')));

create function public.reserve_toyyibpay_bill(
 p_kind text,p_order_key text,p_tracking_token text,p_environment text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_o record; v_a record; v_ref text;
begin
 if p_environment is null or p_environment not in ('sandbox','production') then raise exception 'Invalid payment environment'; end if;
 if p_tracking_token is null or p_tracking_token='' then raise exception 'Invalid payment access'; end if;
 if p_kind='normal' then
   select o.id,o.order_number as reference,o.total as amount,o.payment_status,o.status::text as status,
     o.toyyibpay_bill_code as existing_bill,o.customer_name,o.customer_email,o.customer_phone,o.payment_method
     into v_o from public.orders o where o.id::text=p_order_key and o.tracking_token=p_tracking_token for update;
   if not found then raise exception 'Invalid payment access'; end if;
   if v_o.status<>'queued' or v_o.payment_status not in ('pending','failed') or v_o.payment_method<>'fpx'
      then raise exception 'Order is not eligible for payment'; end if;
   select a.external_reference,a.bill_code,a.amount,a.gateway_environment,a.status into v_a
     from public.normal_payment_attempts a where a.order_id=v_o.id;
 elsif p_kind='bulk' then
   select b.id,b.request_number as reference,b.estimated_total as amount,b.payment_status,b.status,
     b.payment_bill_code as existing_bill,b.customer_name,b.customer_email,b.customer_phone
     into v_o from public.bulk_orders b where b.request_number=p_order_key and b.tracking_token=p_tracking_token for update;
   if not found then raise exception 'Invalid payment access'; end if;
   if v_o.status<>'approved' or v_o.payment_status not in ('unpaid','pending','failed')
     then raise exception 'Bulk order is not eligible for payment'; end if;
   select a.external_reference,a.bill_code,a.amount,a.gateway_environment,a.status into v_a
     from public.bulk_payment_attempts a where a.bulk_order_id=v_o.id;
 else raise exception 'Invalid order type';
 end if;
 if v_o.amount < 1 then raise exception 'Minimum payment is RM 1.00'; end if;
 if v_a.external_reference is not null then
   if v_a.gateway_environment is distinct from p_environment or v_a.amount is distinct from v_o.amount
     then raise exception 'Existing payment requires reconciliation'; end if;
   if v_a.bill_code is null or v_a.status='creating' then
     raise exception 'Payment bill is being created or requires reconciliation'; end if;
   if v_a.status='paid' then raise exception 'Payment already recorded'; end if;
   return jsonb_build_object('bill_code',v_a.bill_code);
 end if;
 if v_o.existing_bill is not null then raise exception 'Existing bill requires reconciliation'; end if;
 v_ref:=case when p_kind='normal' then 'MCN' else 'MCB' end||replace(gen_random_uuid()::text,'-','');
 if p_kind='normal' then
   insert into public.normal_payment_attempts(order_id,external_reference,amount,gateway_environment)
   values(v_o.id,v_ref,v_o.amount,p_environment);
 else
   insert into public.bulk_payment_attempts(bulk_order_id,request_number,external_reference,amount,gateway_environment,status)
   values(v_o.id,v_o.reference,v_ref,v_o.amount,p_environment,'creating');
 end if;
 return jsonb_build_object('external_reference',v_ref,'reference',v_o.reference,'amount',v_o.amount,
   'customer_name',v_o.customer_name,'customer_email',v_o.customer_email,'customer_phone',v_o.customer_phone);
end; $$;

create function public.attach_toyyibpay_bill(
 p_reference text,p_bill_code text,p_environment text
) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_a record; v_o record;
begin
 if p_bill_code is null or p_bill_code !~ '^[A-Za-z0-9_-]{1,100}$' then raise exception 'Invalid bill code'; end if;
 if left(p_reference,3)='MCN' then
   select a.order_id into v_a from public.normal_payment_attempts a where a.external_reference=p_reference;
   if not found then raise exception 'Unknown payment reference'; end if;
   select o.id,o.status::text as status,o.payment_status,o.total as amount into v_o
     from public.orders o where o.id=v_a.order_id for update;
   if not found or v_o.status<>'queued' or v_o.payment_status not in ('pending','failed') then raise exception 'Order no longer eligible'; end if;
   update public.normal_payment_attempts a set bill_code=p_bill_code,status='pending',updated_at=now()
     where a.external_reference=p_reference and a.gateway_environment=p_environment and a.status='creating' and a.amount=v_o.amount;
   if not found then raise exception 'Bill reservation not found or no longer valid'; end if;
   update public.orders set toyyibpay_bill_code=p_bill_code,payment_status='pending',
     payment_details=payment_details||jsonb_build_object('status','pending','provider','ToyyibPay')
     where id=v_o.id;
 elsif left(p_reference,3)='MCB' then
   select a.bulk_order_id into v_a from public.bulk_payment_attempts a where a.external_reference=p_reference;
   if not found then raise exception 'Unknown payment reference'; end if;
   select b.id,b.status,b.payment_status,b.estimated_total as amount into v_o
     from public.bulk_orders b where b.id=v_a.bulk_order_id for update;
   if not found or v_o.status<>'approved' or v_o.payment_status not in ('unpaid','pending','failed') then raise exception 'Bulk order no longer eligible'; end if;
   update public.bulk_payment_attempts a set bill_code=p_bill_code,status='pending',updated_at=now()
     where a.external_reference=p_reference and a.gateway_environment=p_environment and a.status='creating' and a.amount=v_o.amount;
   if not found then raise exception 'Bill reservation not found or no longer valid'; end if;
   update public.bulk_orders set payment_bill_code=p_bill_code,payment_amount=v_o.amount,
     payment_status='pending',payment_updated_at=now(),updated_at=now() where id=v_o.id;
 else raise exception 'Unknown payment reference';
 end if;
end; $$;

-- Callable by service_role only, after authenticated gateway verification.
-- Lock the parent before the ledger, like reserve/attach, to serialize callbacks.
create function public.settle_toyyibpay_bill(
 p_reference text,p_bill_code text,p_environment text,p_amount numeric,
 p_status text,p_gateway_reference text,p_gateway_payload jsonb
) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_a record; v_o record; v_now timestamptz:=now(); v_auto boolean; v_next public.order_status;
begin
 if p_status is null or p_status not in ('pending','failed','paid') then raise exception 'Invalid payment status'; end if;
 if p_status='paid' and nullif(p_gateway_reference,'') is null then raise exception 'Verified gateway reference required'; end if;
 if left(p_reference,3)='MCN' then
   select a.order_id into v_a from public.normal_payment_attempts a where a.external_reference=p_reference;
   if not found then raise exception 'Unknown payment reference'; end if;
   select o.* into v_o from public.orders o where o.id=v_a.order_id for update;
   if not found then raise exception 'Unknown order'; end if;
   select a.* into v_a from public.normal_payment_attempts a where a.external_reference=p_reference for update;
   if v_a.bill_code is distinct from p_bill_code or p_bill_code is null
      or v_a.gateway_environment is distinct from p_environment or v_a.amount is distinct from p_amount
      or v_o.total is distinct from v_a.amount or v_o.toyyibpay_bill_code is distinct from p_bill_code
      then raise exception 'Payment does not match order'; end if;
   if v_a.status='paid' then return; end if;
   if v_o.payment_status not in ('pending','failed') then raise exception 'Order requires payment reconciliation'; end if;
   update public.normal_payment_attempts set status=p_status,gateway_reference=p_gateway_reference,
     gateway_payload=coalesce(p_gateway_payload,'{}'::jsonb),updated_at=v_now,
     paid_at=case when p_status='paid' then v_now else null end where id=v_a.id;
   -- Start an ASAP auto-approved order only after money is verified. Scheduled
   -- orders wait for staff to start the preparation countdown.
   v_next:=v_o.status;
   if p_status='paid' and v_o.status='queued' and v_o.pickup_mode='asap' then
     select not coalesce((setting_value->>'requireApproval')::boolean,true) into v_auto
       from public.admin_settings where setting_key='orders';
     if coalesce(v_auto,false) then v_next:='preparing'; end if;
   end if;
   update public.orders set payment_status=p_status,
     payment_reference=case when p_status='paid' then p_gateway_reference else payment_reference end,
     paid_at=case when p_status='paid' then v_now else paid_at end,
     payment_details=payment_details||jsonb_build_object('provider','ToyyibPay','status',p_status),
     status=v_next,estimated_ready_at=case when v_next='preparing' and v_o.status='queued'
       then v_now+make_interval(mins=>v_o.estimated_minutes) else estimated_ready_at end
     where id=v_o.id;
   if p_status='paid' then
     insert into public.order_status_history(order_id,status,note,changed_by)
       values(v_o.id,v_next,'ToyyibPay payment verified',null);
   end if;
 elsif left(p_reference,3)='MCB' then
   select a.bulk_order_id into v_a from public.bulk_payment_attempts a where a.external_reference=p_reference;
   if not found then raise exception 'Unknown payment reference'; end if;
   select b.* into v_o from public.bulk_orders b where b.id=v_a.bulk_order_id for update;
   if not found then raise exception 'Unknown bulk order'; end if;
   select a.* into v_a from public.bulk_payment_attempts a where a.external_reference=p_reference for update;
   if v_a.bill_code is distinct from p_bill_code or p_bill_code is null
      or v_a.gateway_environment is distinct from p_environment or v_a.amount is distinct from p_amount
      or v_o.estimated_total is distinct from v_a.amount or v_o.payment_bill_code is distinct from p_bill_code
      then raise exception 'Payment does not match bulk order'; end if;
   if v_a.status='paid' then return; end if;
   if v_o.status<>'approved' or v_o.payment_status not in ('pending','failed') then raise exception 'Bulk order requires payment reconciliation'; end if;
   update public.bulk_payment_attempts set status=p_status,gateway_reference=p_gateway_reference,
     gateway_payload=coalesce(p_gateway_payload,'{}'::jsonb),updated_at=v_now,
     paid_at=case when p_status='paid' then v_now else null end where id=v_a.id;
   update public.bulk_orders set payment_status=p_status,
     payment_reference=case when p_status='paid' then p_gateway_reference else payment_reference end,
     paid_at=case when p_status='paid' then v_now else paid_at end,
     payment_updated_at=v_now,updated_at=v_now where id=v_o.id;
 else raise exception 'Unknown payment reference';
 end if;
end; $$;

revoke all on function public.reserve_toyyibpay_bill(text,text,text,text) from public,anon,authenticated;
revoke all on function public.attach_toyyibpay_bill(text,text,text) from public,anon,authenticated;
revoke all on function public.settle_toyyibpay_bill(text,text,text,numeric,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.reserve_toyyibpay_bill(text,text,text,text) to service_role;
grant execute on function public.attach_toyyibpay_bill(text,text,text) to service_role;
grant execute on function public.settle_toyyibpay_bill(text,text,text,numeric,text,text,jsonb) to service_role;

-- Keep the live RPC signatures and existing countdown/status behavior intact.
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
     and (o.payment_status in ('pending','paid') or (o.payment_status='failed' and o.toyyibpay_bill_code is not null))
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
   nullif(btrim(p_payment_method),''),jsonb_build_object('provider','ToyyibPay','bank',p_payment_details->>'bank','ewallet',p_payment_details->>'ewallet','status','pending'),
   p_pickup_mode,case when p_pickup_mode='schedule' then p_pickup_time else null end,
   'queued'::public.order_status,
   v_estimated_minutes,null)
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
 values(v_order_id,'queued'::public.order_status,
   'Order placed; awaiting verified payment',auth.uid());

 return query select o.id,o.order_number,o.queue_number,o.tracking_token from public.orders o where o.id=v_order_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_order_for_tracking(p_order_id bigint, p_tracking_token text)
 RETURNS TABLE(id bigint, order_number text, queue_number integer, customer_email text, payment_method text, payment_details jsonb, status order_status, pickup_mode text, pickup_time timestamp with time zone, subtotal numeric, tax numeric, total numeric, estimated_minutes integer, estimated_ready_at timestamp with time zone, created_at timestamp with time zone, items jsonb)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select
    o.id,
    o.order_number,
    o.queue_number,
    o.customer_email,
    o.payment_method,
    o.payment_details || jsonb_build_object('status',o.payment_status),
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

CREATE OR REPLACE FUNCTION public.get_public_pickup_slots(p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
     and (o.payment_status in ('pending','paid') or (o.payment_status='failed' and o.toyyibpay_bill_code is not null))
     and date_trunc('minute',o.pickup_time)=date_trunc('minute',v_slot_timestamp);
   if v_slot_timestamp>=now()+make_interval(mins=>v_min_lead) and v_count<v_max then
     v_slots:=v_slots||jsonb_build_array(jsonb_build_object('time',to_char(v_slot,'HH24:MI'),'remaining',v_max-v_count));
   end if;
   v_slot:=v_slot+interval '30 minutes';
 end loop;
 return v_slots;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_staff_orders(p_page integer DEFAULT 1, p_page_size integer DEFAULT 12, p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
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
    'unpaid',count(*) filter(where v_is_admin and o.payment_status in ('pending','failed','expired')
      and (v_start is null or o.created_at>=v_start) and (v_end is null or o.created_at<v_end))
  ) into v_counts from public.orders o;

  select count(*)::integer into v_total
  from public.orders o
  where (
      p_status is null
      or (p_status='unpaid' and o.payment_status in ('pending','failed','expired'))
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
        or (p_status='unpaid' and o.payment_status in ('pending','failed','expired'))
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

CREATE OR REPLACE FUNCTION public.get_staff_orders_live()
 RETURNS TABLE(id bigint, order_number text, queue_number integer, customer_name text, customer_email text, customer_phone text, subtotal numeric, tax numeric, total numeric, payment_method text, payment_details jsonb, pickup_mode text, pickup_time timestamp with time zone, estimated_minutes integer, estimated_ready_at timestamp with time zone, status order_status, tracking_token text, created_at timestamp with time zone, updated_at timestamp with time zone, items jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
  where o.status not in ('completed', 'cancelled') and o.payment_status = 'paid'
  order by
    case when lower(coalesce(o.pickup_mode, '')) in ('schedule', 'scheduled')
              or o.pickup_time is not null then 0 else 1 end,
    coalesce(o.pickup_time, o.created_at) asc,
    o.created_at desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_order_estimated_minutes(p_order_id bigint, p_minutes integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_current_status public.order_status;
begin
  if not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to update estimated preparation time' using errcode = '42501';
  end if;

  if p_minutes is null or p_minutes < 0 or p_minutes > 240 then
    raise exception 'Estimated preparation time must be between 0 and 240 minutes' using errcode = '22023';
  end if;

  select o.status
    into v_current_status
  from public.orders o
  where o.id = p_order_id and o.payment_status = 'paid'
  for update;

  if not found then
    raise exception 'Order not found or unpaid';
  end if;

  if v_current_status <> 'preparing' then
    raise exception 'Preparation time can only be adjusted while an order is Preparing' using errcode = '22023';
  end if;

  update public.orders o
  set estimated_minutes = p_minutes,
      estimated_ready_at = now() + make_interval(mins => p_minutes),
      updated_by = auth.uid(),
      updated_at = now()
  where o.id = p_order_id;
end;
$function$;


-- Defense in depth: legacy service-role callbacks cannot mark an unpaid
-- order paid without the corresponding already-verified ledger record.
create function public.require_verified_toyyibpay_payment()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 if new.payment_status <> 'paid' then return new; end if;
 if tg_op='UPDATE' then
   if old.payment_status='paid' then return new; end if;
 end if;
 if tg_table_name='orders' then
   if not exists(select 1 from public.normal_payment_attempts a
     where a.order_id=new.id and a.status='paid' and a.amount=new.total
       and a.bill_code=new.toyyibpay_bill_code and a.gateway_reference=new.payment_reference
       and a.paid_at is not null and new.paid_at is not null)
   then raise exception 'Verified normal payment required' using errcode='23514'; end if;
 elsif tg_table_name='bulk_orders' then
   if not exists(select 1 from public.bulk_payment_attempts a
     where a.bulk_order_id=new.id and a.status='paid' and a.amount=new.estimated_total
       and a.bill_code=new.payment_bill_code and a.gateway_reference=new.payment_reference
       and a.paid_at is not null and new.paid_at is not null)
   then raise exception 'Verified bulk payment required' using errcode='23514'; end if;
 end if;
 return new;
end; $$;
revoke all on function public.require_verified_toyyibpay_payment() from public,anon,authenticated;
grant execute on function public.require_verified_toyyibpay_payment() to service_role;
create trigger orders_require_verified_payment before insert or update of payment_status on public.orders
 for each row execute function public.require_verified_toyyibpay_payment();
create trigger bulk_orders_require_verified_payment before insert or update of payment_status on public.bulk_orders
 for each row execute function public.require_verified_toyyibpay_payment();
