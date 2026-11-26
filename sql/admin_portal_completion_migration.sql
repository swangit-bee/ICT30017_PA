-- Consolidated Admin Portal functionality and security migration.
-- This migration records the final database state used by the admin portal.
begin;

create table if not exists public.admin_settings (
 setting_key text primary key,
 setting_value jsonb not null default '{}'::jsonb,
 updated_by uuid,
 updated_at timestamptz not null default now()
);

create table if not exists public.order_item_cost_components (
 order_item_id uuid not null references public.order_items(id) on delete cascade,
 component_key text not null,
 component_name text not null,
 cost_price numeric(10,2) not null check(cost_price>=0),
 captured_at timestamptz not null default now(),
 primary key(order_item_id,component_key)
);

alter table public.employees enable row level security;
drop policy if exists "Allow admins to manage employees" on public.employees;
drop policy if exists "Allow admins to see all employee data" on public.employees;
drop policy if exists employees_select_self_or_admin on public.employees;
drop policy if exists employees_admin_update on public.employees;
create policy employees_select_self_or_admin on public.employees for select to authenticated
 using((select public.is_admin()) or auth_id=(select auth.uid()) or lower(coalesce(email,''))=lower(coalesce((select auth.jwt()->>'email'),'')));
create policy employees_admin_update on public.employees for update to authenticated
 using((select public.is_admin())) with check((select public.is_admin()));
revoke all on public.employees from public,anon,authenticated;
grant select(id,auth_id,name,email,role,status,created_at,updated_at,phone_number,date_added,date_suspended,date_reactivated,last_login,password_setup_required,created_by,updated_by)
 on public.employees to authenticated;
grant update(name,email,role,status,phone_number,date_added,date_suspended,date_reactivated,last_login,password_setup_required,updated_at,updated_by)
 on public.employees to authenticated;

alter table public.menu enable row level security;
drop policy if exists "Allow admins to create menu items" on public.menu;
drop policy if exists "Allow admins to delete menu items" on public.menu;
drop policy if exists "Allow admins to update all fields" on public.menu;
drop policy if exists "Allow public read access to menu" on public.menu;
drop policy if exists "Allow staff to update availability only" on public.menu;
drop policy if exists menu_select_anon on public.menu;
drop policy if exists menu_select_authenticated on public.menu;
drop policy if exists menu_insert_admin on public.menu;
drop policy if exists menu_update_admin on public.menu;
drop policy if exists menu_update_staff on public.menu;
drop policy if exists menu_update_active_staff_or_admin on public.menu;
drop policy if exists menu_delete_admin on public.menu;
create policy menu_select_public on public.menu for select to anon,authenticated using(true);
create policy menu_insert_admin on public.menu for insert to authenticated with check(public.is_admin());
create policy menu_update_active_staff_or_admin on public.menu for update to authenticated using((select public.is_admin()) or (select public.is_staff())) with check((select public.is_admin()) or (select public.is_staff()));
create policy menu_delete_admin on public.menu for delete to authenticated using(public.is_admin());
revoke all on public.menu from public,anon,authenticated;
grant select on public.menu to anon,authenticated;
grant insert,update,delete on public.menu to authenticated;

alter table public.orders enable row level security;
drop policy if exists orders_staff_admin_select on public.orders;
drop policy if exists orders_staff_admin_update on public.orders;
create policy orders_staff_admin_select on public.orders for select to authenticated using(public.is_staff() or public.is_admin());
revoke all on public.orders from public,anon,authenticated;
grant select on public.orders to authenticated;

alter table public.order_items enable row level security;
drop policy if exists order_items_staff_admin_select on public.order_items;
create policy order_items_staff_admin_select on public.order_items for select to authenticated using(public.is_staff() or public.is_admin());
revoke all on public.order_items from public,anon,authenticated;
grant select on public.order_items to authenticated;

alter table public.order_status_history enable row level security;
drop policy if exists order_status_history_staff_admin_select on public.order_status_history;
drop policy if exists order_status_history_staff_admin_insert on public.order_status_history;
create policy order_status_history_staff_admin_select on public.order_status_history for select to authenticated using(public.is_staff() or public.is_admin());
revoke all on public.order_status_history from public,anon,authenticated;
grant select on public.order_status_history to authenticated;

alter table public.menu_costs enable row level security;
alter table public.order_item_costs enable row level security;
alter table public.order_item_cost_components enable row level security;
alter table public.operating_expenses enable row level security;
revoke all on public.menu_costs,public.order_item_costs,public.order_item_cost_components,public.operating_expenses from public,anon,authenticated;

alter table public.whatsapp_notification_logs enable row level security;
revoke all on public.whatsapp_notification_logs from public,anon,authenticated;

alter table public.admin_settings enable row level security;
drop policy if exists admin_settings_admin_all on public.admin_settings;
create policy admin_settings_admin_all on public.admin_settings for all to authenticated using(public.is_admin()) with check(public.is_admin());
revoke all on public.admin_settings from public,anon,authenticated;
grant select,insert,update,delete on public.admin_settings to authenticated;

alter table public.operating_expenses drop constraint if exists operating_expenses_category_check;
alter table public.operating_expenses add constraint operating_expenses_category_check
 check(category=any(array['Utilities','Rent','Staff Wages','Marketing','Maintenance','Other']::text[]));

create or replace function public.enforce_staff_menu_update_fields()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if public.is_staff() and not public.is_admin() and
 (to_jsonb(old)-'available'-'updated_at') is distinct from (to_jsonb(new)-'available'-'updated_at') then
  raise exception 'Staff can update only menu availability';
 end if;
 return new;
end;$$;
drop trigger if exists trg_enforce_staff_menu_update_fields on public.menu;
create trigger trg_enforce_staff_menu_update_fields before update on public.menu
 for each row execute function public.enforce_staff_menu_update_fields();
revoke all on function public.enforce_staff_menu_update_fields() from public,anon,authenticated;
alter function public.orders_before_insert_defaults() set search_path=pg_catalog,public;
alter function public.generate_employee_id() set search_path=pg_catalog,public;
alter function public.set_updated_at() set search_path=pg_catalog,public;
alter function public.next_order_number() set search_path=pg_catalog,public;

CREATE OR REPLACE FUNCTION public.admin_reschedule_order(p_order_id bigint, p_pickup_time timestamp with time zone, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_status public.order_status;
begin
 if not public.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if p_pickup_time is null or p_pickup_time<=now() then raise exception 'Choose a future pickup time'; end if;
 select status into v_status from public.orders where id=p_order_id for update;
 if not found then raise exception 'Order not found'; end if;
 if v_status in ('completed','cancelled') then raise exception 'Completed or cancelled orders cannot be rescheduled'; end if;
 update public.orders set pickup_mode='schedule',pickup_time=p_pickup_time,updated_by=auth.uid(),updated_at=now() where id=p_order_id;
 insert into public.order_status_history(order_id,status,note,changed_by)
 values(p_order_id,v_status,coalesce(nullif(btrim(p_note),''),'Pickup time rescheduled'),auth.uid());
end;
$function$;

CREATE OR REPLACE FUNCTION public.complete_staff_password_setup()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  update public.employees
  set status='active', password_setup_required=false, updated_at=now()
  where auth_id=auth.uid() and lower(role)='staff' and lower(coalesce(status,''))='invited';
  if not found then raise exception 'No invited staff profile found for this account' using errcode='42501'; end if;
end;
$function$;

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
 if p_customer_phone is null or btrim(p_customer_phone)='' then raise exception 'Customer phone is required'; end if;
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
   if v_hours_row is not null and (coalesce((v_hours_row->>'open')::boolean,false)=false
      or v_local_pickup::time < (v_hours_row->>'from')::time
      or v_local_pickup::time >= (v_hours_row->>'to')::time) then
     raise exception 'M Coffee is currently outside its operating hours';
   end if;
 elsif p_pickup_mode='schedule' then
   if not coalesce((v_order_settings->>'enableScheduled')::boolean,true) then raise exception 'Scheduled pickup is currently disabled'; end if;
   if p_pickup_time is null then raise exception 'Choose a scheduled pickup date and time'; end if;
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
       when v_temp='hot' then m.price_hot
       when v_temp='cold' then m.price_cold
       when v_temp='blended' then m.price_blended
       else coalesce(nullif(m.price_cold,0),nullif(m.price_hot,0),nullif(m.price_blended,0))
     end
   into v_name,v_base_price
   from public.menu m where m.id=v_menu_id and m.category<>'Add On' and m.available=true;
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
     from public.menu m where m.id=v_addon_id and m.category='Add On' and m.available=true;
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
     case when v_temp='hot' then m.price_hot when v_temp='cold' then m.price_cold
       when v_temp='blended' then m.price_blended
       else coalesce(nullif(m.price_cold,0),nullif(m.price_hot,0),nullif(m.price_blended,0)) end
   into v_name,v_base_price from public.menu m where m.id=v_menu_id and m.category<>'Add On' and m.available=true;
   v_addon_ids:=coalesce(v_item->'options'->'addon_ids','[]'::jsonb);
   v_addon_price:=0; v_addon_names:='[]'::jsonb;
   for v_addon_id in select jsonb_array_elements_text(v_addon_ids)
   loop
     select m.name,case when lower(m.name)='fresh milk' then 0 else coalesce(nullif(m.price_cold,0),nullif(m.price_hot,0),nullif(m.price_blended,0),0) end
     into v_addon_name,v_unit_price from public.menu m where m.id=v_addon_id and m.category='Add On' and m.available=true;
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

CREATE OR REPLACE FUNCTION public.enforce_staff_menu_update_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
 if public.is_staff() and not public.is_admin() and
 (to_jsonb(old)-'available'-'updated_at') is distinct from (to_jsonb(new)-'available'-'updated_at') then
 raise exception 'Staff can update only menu availability';
 end if;
 return new;
end;$function$;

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
  where o.status='completed' and o.created_at>=(p_start::timestamp at time zone 'Asia/Kuching') and o.created_at<((p_end+1)::timestamp at time zone 'Asia/Kuching');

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
    where o.status='completed' and o.created_at>=(p_start::timestamp at time zone 'Asia/Kuching') and o.created_at<((p_end+1)::timestamp at time zone 'Asia/Kuching')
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

CREATE OR REPLACE FUNCTION public.finance_save_expense(p_expense_date date, p_category text, p_description text, p_amount numeric)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_id bigint;
begin
 perform public.finance_assert_admin();
 if p_expense_date is null or p_category not in ('Utilities','Rent','Staff Wages','Marketing','Maintenance','Other')
 or nullif(btrim(p_description),'') is null or p_amount is null or p_amount<=0 then
   raise exception 'Provide a valid date, category, description and positive amount';
 end if;
 insert into public.operating_expenses(expense_date,category,description,amount,created_by)
 values(p_expense_date,p_category,btrim(p_description),round(p_amount,2),auth.uid()) returning id into v_id;
 return v_id;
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

CREATE OR REPLACE FUNCTION public.get_admin_customer_orders(p_customer_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin() then
    raise exception 'Not authorized to view customer orders';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id,
      'order_number', o.order_number,
      'customer_name', o.customer_name,
      'customer_email', o.customer_email,
      'customer_phone', o.customer_phone,
      'total', o.total,
      'payment_method', o.payment_method,
      'pickup_mode', o.pickup_mode,
      'pickup_time', o.pickup_time,
      'status', o.status,
      'created_at', o.created_at,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', i.name,
          'quantity', i.quantity,
          'line_total', i.line_total
        ) order by i.created_at asc)
        from public.order_items i
        where i.order_id = o.id
      ), '[]'::jsonb)
    ) order by o.created_at desc, o.id desc)
    from public.orders o
    where case
      when p_customer_key like 'email:%' then 'email:' || lower(btrim(o.customer_email)) = p_customer_key
      when p_customer_key like 'phone:%' then 'phone:' || btrim(o.customer_phone) = p_customer_key
      when p_customer_key like 'order:%' then 'order:' || o.id::text = p_customer_key
      else false
    end
  ), '[]'::jsonb);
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

  select count(*)::integer, coalesce(sum(case when o.status = 'completed' then o.subtotal else 0 end), 0)::numeric(12,2)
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
          coalesce(sum(case when status = 'completed' then subtotal else 0 end), 0)::numeric(12,2) as total_spent,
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
    group by coalesce(i.menu_item_id, 'name:' || lower(i.name)), i.name
  )
  select jsonb_build_object(
    'total_revenue', coalesce(sum(o.subtotal) filter (where o.status = 'completed'), 0)::numeric(12,2),
    'total_orders', count(*)::integer,
    'completed_orders', count(*) filter (where o.status = 'completed')::integer,
    'cancelled_orders', count(*) filter (where o.status = 'cancelled')::integer,
    'average_order_value', coalesce(
      sum(o.subtotal) filter (where o.status = 'completed')
      / nullif(count(*) filter (where o.status = 'completed'), 0),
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
      coalesce(sum(o.subtotal) filter (where o.status = 'completed'), 0)::numeric(12,2) as revenue,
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
        and o.created_at >= p_start_date
        and o.created_at < p_end_date
    ), 0)::numeric(12,2),
    'previous_revenue', coalesce((
      select sum(o.subtotal)
      from public.orders o
      where o.status = 'completed'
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
    'recognised_sales_definition', 'Completed sales are the sum of completed orders.subtotal before tax; payment collection and refunds are not represented in the schema.',
    'peak_hours_definition', 'All orders grouped into one-hour buckets from 08:30 to 16:30 Asia/Kuching. Public holidays are not enforced.',
    'product_category_definition', 'Historical order items do not have a reliable category relationship, so category is shown only when supported by stored data.'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 select case when public.is_admin() then 'admin' when public.is_staff() then 'staff' else null end;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_order_settings()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select jsonb_build_object(
    'orders', coalesce((select setting_value from public.admin_settings where setting_key='orders'), '{}'::jsonb),
    'hours', coalesce((select setting_value from public.admin_settings where setting_key='hours'), '[]'::jsonb),
    'cafe', coalesce((select jsonb_build_object('name',setting_value->>'name','tagline',setting_value->>'tagline','phone',setting_value->>'phone','email',setting_value->>'email') from public.admin_settings where setting_key='cafe'), '{}'::jsonb)
  );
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

CREATE OR REPLACE FUNCTION public.get_staff_orders()
 RETURNS TABLE(id bigint, order_number text, queue_number integer, customer_name text, customer_email text, customer_phone text, subtotal numeric, tax numeric, total numeric, payment_method text, payment_details jsonb, pickup_mode text, pickup_time timestamp with time zone, estimated_minutes integer, status order_status, tracking_token text, created_at timestamp with time zone, updated_at timestamp with time zone, items jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (
    public.is_staff()
    or public.is_admin()
  ) then
    raise exception 'Not authorized to view orders';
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
  order by o.created_at desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_staff_orders(p_page integer DEFAULT 1, p_page_size integer DEFAULT 12, p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text)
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
begin
  if not (
    public.is_staff()
    or public.is_admin()
  ) then
    raise exception 'Not authorized to view orders';
  end if;

  select count(*)::integer
  into v_total_count
  from public.orders o
  where (p_status is null or o.status = p_status::public.order_status)
    and (
      v_search is null
      or lower(coalesce(o.order_number, '')) like '%' || v_search || '%'
      or o.id::text like '%' || v_search || '%'
      or lower(coalesce(o.customer_name, '')) like '%' || v_search || '%'
      or lower(coalesce(o.customer_email, '')) like '%' || v_search || '%'
      or lower(coalesce(o.customer_phone, '')) like '%' || v_search || '%'
      or exists (
        select 1
        from public.order_items search_item
        where search_item.order_id = o.id
          and lower(coalesce(search_item.name, '')) like '%' || v_search || '%'
      )
    );

  return jsonb_build_object(
    'page', v_page,
    'page_size', v_page_size,
    'total_count', v_total_count,
    'total_pages', case when v_total_count = 0 then 0 else ceil(v_total_count::numeric / v_page_size)::integer end,
    'status_counts', (select coalesce(jsonb_object_agg(status_key, status_count), '{}'::jsonb) from (select o2.status::text as status_key, count(*)::integer as status_count from public.orders o2 group by o2.status) status_totals),
    'orders', coalesce((
      select jsonb_agg(order_row order by order_row.created_at desc)
      from (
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
          o.status,
          o.tracking_token,
          o.created_at,
          o.updated_at,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'name', i.name,
              'unit_price', i.unit_price,
              'quantity', i.quantity,
              'line_total', i.line_total,
              'options', i.options,
              'created_at', i.created_at
            ) order by i.created_at asc)
            from public.order_items i
            where i.order_id = o.id
          ), '[]'::jsonb) as items
        from public.orders o
        where (p_status is null or o.status = p_status::public.order_status)
          and (
            v_search is null
            or lower(coalesce(o.order_number, '')) like '%' || v_search || '%'
            or o.id::text like '%' || v_search || '%'
            or lower(coalesce(o.customer_name, '')) like '%' || v_search || '%'
            or lower(coalesce(o.customer_email, '')) like '%' || v_search || '%'
            or lower(coalesce(o.customer_phone, '')) like '%' || v_search || '%'
            or exists (
              select 1
              from public.order_items search_item
              where search_item.order_id = o.id
                and lower(coalesce(search_item.name, '')) like '%' || v_search || '%'
            )
          )
        order by o.created_at desc
        limit v_page_size
        offset (v_page - 1) * v_page_size
      ) order_row
    ), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 select exists(select 1 from public.employees e
 where (e.auth_id=auth.uid() or lower(coalesce(e.email,''))=lower(coalesce(auth.jwt()->>'email','')) or e.id::text=auth.uid()::text)
 and lower(coalesce(e.role,''))='admin' and lower(coalesce(e.status,'active'))='active');
$function$;

CREATE OR REPLACE FUNCTION public.is_staff()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 select exists(select 1 from public.employees e
 where (e.auth_id=auth.uid() or lower(coalesce(e.email,''))=lower(coalesce(auth.jwt()->>'email','')) or e.id::text=auth.uid()::text)
 and lower(coalesce(e.role,''))='staff' and lower(coalesce(e.status,'active'))='active');
$function$;

CREATE OR REPLACE FUNCTION public.set_order_estimated_minutes(p_order_id bigint, p_minutes integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
 if not(public.is_staff() or public.is_admin()) then raise exception 'Not authorized' using errcode='42501'; end if;
 if p_minutes is null or p_minutes<0 or p_minutes>240 then raise exception 'Estimated wait must be between 0 and 240 minutes'; end if;
 update public.orders set estimated_minutes=p_minutes,estimated_ready_at=case when p_minutes=0 then now() else now()+make_interval(mins=>p_minutes) end,
 updated_by=auth.uid(),updated_at=now() where id=p_order_id;
 if not found then raise exception 'Order not found'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_order_status(p_order_id bigint, p_status order_status, p_note text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, status order_status, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_previous public.order_status;
begin
 if not(public.is_staff() or public.is_admin()) then raise exception 'Not authorized to update order status' using errcode='42501'; end if;
 select o.status into v_previous from public.orders o where o.id=p_order_id for update;
 if not found then raise exception 'Order not found'; end if;
 if v_previous=p_status then
   return query select o.id,o.status,o.updated_at from public.orders o where o.id=p_order_id;
   return;
 end if;
 if not (
   (v_previous='queued' and p_status in ('preparing','cancelled')) or
   (v_previous='preparing' and p_status in ('ready','cancelled')) or
   (v_previous='ready' and p_status in ('completed','cancelled'))
 ) then raise exception 'Invalid order status transition: % to %',v_previous,p_status; end if;
 update public.orders o set status=p_status,updated_by=auth.uid(),updated_at=now() where o.id=p_order_id;
 insert into public.order_status_history(order_id,status,note,changed_by)
 values(p_order_id,p_status,coalesce(nullif(btrim(p_note),''),'Status changed by staff'),auth.uid());
 return query select o.id,o.status,o.updated_at from public.orders o where o.id=p_order_id;
end;
$function$;

update public.employees set status='active',updated_at=now() where lower(coalesce(status,''))='approved';
update public.employees set status='invited',updated_at=now() where lower(coalesce(status,''))='pending';
update public.employees e set auth_id=u.id,updated_at=now() from auth.users u
 where e.auth_id is null and lower(e.email)=lower(u.email);
update public.employees set status='invited',updated_at=now()
 where lower(role)='staff' and auth_id is null and lower(coalesce(status,'')) in ('active','approved');

insert into public.admin_settings(setting_key,setting_value) values
('hours','[
 {"day":"Monday","open":true,"from":"08:00","to":"18:00"},
 {"day":"Tuesday","open":true,"from":"08:00","to":"18:00"},
 {"day":"Wednesday","open":true,"from":"08:00","to":"18:00"},
 {"day":"Thursday","open":true,"from":"08:00","to":"18:00"},
 {"day":"Friday","open":true,"from":"08:00","to":"17:00"},
 {"day":"Saturday","open":true,"from":"09:00","to":"15:00"},
 {"day":"Sunday","open":false,"from":"09:00","to":"13:00"}
]'::jsonb),
('orders','{"enableASAP":true,"enableScheduled":true,"requireApproval":true,"minLead":60,"maxAdvance":7,"maxPerSlot":10}'::jsonb)
on conflict(setting_key) do nothing;

revoke all on function public.is_admin() from public,anon;
revoke all on function public.is_staff() from public,anon;
revoke all on function public.get_my_role() from public,anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.get_my_role() to authenticated;
revoke all on function public.get_admin_reports(timestamptz,timestamptz,timestamptz,timestamptz,integer,integer,text,text,text,text) from public,anon;
grant execute on function public.get_admin_reports(timestamptz,timestamptz,timestamptz,timestamptz,integer,integer,text,text,text,text) to authenticated;
revoke all on function public.get_admin_customers(integer,integer,text,timestamptz,timestamptz) from public,anon;
grant execute on function public.get_admin_customers(integer,integer,text,timestamptz,timestamptz) to authenticated;
revoke all on function public.get_admin_customer_orders(text) from public,anon;
grant execute on function public.get_admin_customer_orders(text) to authenticated;
revoke all on function public.get_staff_orders(integer,integer,text,text) from public,anon;
grant execute on function public.get_staff_orders(integer,integer,text,text) to authenticated;
revoke all on function public.get_staff_orders() from public,anon,authenticated;
revoke all on function public.set_order_status(bigint,public.order_status,text) from public,anon;
grant execute on function public.set_order_status(bigint,public.order_status,text) to authenticated;
revoke all on function public.finance_assert_admin() from public,anon,authenticated;
revoke all on function public.finance_get_report(date,date) from public,anon;
revoke all on function public.finance_list_expenses(date,date) from public,anon;
revoke all on function public.finance_save_expense(date,text,text,numeric) from public,anon;
revoke all on function public.finance_delete_expense(bigint) from public,anon;
revoke all on function public.finance_get_menu_costs() from public,anon;
revoke all on function public.finance_save_menu_cost(text,numeric) from public,anon;
grant execute on function public.finance_get_report(date,date) to authenticated;
grant execute on function public.finance_list_expenses(date,date) to authenticated;
grant execute on function public.finance_save_expense(date,text,text,numeric) to authenticated;
grant execute on function public.finance_delete_expense(bigint) to authenticated;
grant execute on function public.finance_get_menu_costs() to authenticated;
grant execute on function public.finance_save_menu_cost(text,numeric) to authenticated;
revoke all on function public.finance_update_expense(bigint,date,text,text,numeric) from public,anon;
grant execute on function public.finance_update_expense(bigint,date,text,text,numeric) to authenticated;
revoke all on function public.admin_reschedule_order(bigint,timestamptz,text) from public,anon;
revoke all on function public.set_order_estimated_minutes(bigint,integer) from public,anon;
grant execute on function public.admin_reschedule_order(bigint,timestamptz,text) to authenticated;
grant execute on function public.set_order_estimated_minutes(bigint,integer) to authenticated;
revoke all on function public.complete_staff_password_setup() from public,anon;
grant execute on function public.complete_staff_password_setup() to authenticated;
revoke all on function public.get_public_order_settings() from public;
grant execute on function public.get_public_order_settings() to anon,authenticated;
revoke all on function public.get_public_pickup_slots(date) from public;
grant execute on function public.get_public_pickup_slots(date) to anon,authenticated;
revoke all on function public.create_customer_order(text,text,text,text,timestamptz,text,jsonb,jsonb) from public;
grant execute on function public.create_customer_order(text,text,text,text,timestamptz,text,jsonb,jsonb) to anon,authenticated;
-- Historical order_items without menu_item_id are intentionally not backfilled with guessed costs.
-- P&L reports therefore show incomplete coverage until new, fully linked orders are costed.
commit;
notify pgrst,'reload schema';
