-- Recalculate bulk cart and order pricing from the live menu table.
-- Browser-supplied prices are ignored; menu variants and add-ons are priced server-side.

create or replace function public.bulk_menu_unit_price(
  p_item_name text, p_temperature text, p_milk text, p_addons jsonb
) returns numeric
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_item public.menu%rowtype;
  v_option public.menu%rowtype;
  v_price numeric(12,2);
  v_addon jsonb;
  v_option_name text;
  v_temp text := lower(btrim(coalesce(p_temperature,'')));
begin
  select * into v_item from public.menu m
  where lower(m.name)=lower(btrim(coalesce(p_item_name,'')))
    and coalesce(m.available,false)=true and coalesce(m.is_archived,false)=false
  limit 1;
  if not found or v_item.category='Add On' then
    raise exception 'A selected menu item is unavailable: %', p_item_name;
  end if;

  if v_temp='hot' then
    if not coalesce(v_item.available_hot,false) or coalesce(v_item.price_hot,0)<=0 then raise exception 'Hot option is unavailable for %',v_item.name; end if;
    v_price:=v_item.price_hot;
  elsif v_temp='cold' then
    if not coalesce(v_item.available_cold,false) or coalesce(v_item.price_cold,0)<=0 then raise exception 'Cold option is unavailable for %',v_item.name; end if;
    v_price:=v_item.price_cold;
  elsif v_temp='blended' then
    if not coalesce(v_item.available_blended,false) or coalesce(v_item.price_blended,0)<=0 then raise exception 'Blended option is unavailable for %',v_item.name; end if;
    v_price:=v_item.price_blended;
  else
    v_price:=coalesce(nullif(v_item.price_hot,0),nullif(v_item.price_cold,0),nullif(v_item.price_blended,0));
    if v_price is null or v_price<=0 then raise exception 'No valid price is configured for %',v_item.name; end if;
  end if;

  if nullif(btrim(coalesce(p_milk,'')),'') is not null then
    select * into v_option from public.menu where category='Add On'
      and lower(name)=lower(btrim(p_milk)) and available=true
      and coalesce(is_archived,false)=false limit 1;
    if not found then raise exception 'Selected milk option is unavailable: %',p_milk; end if;
    if lower(v_option.name)<>'fresh milk' then
      v_price:=v_price+coalesce(nullif(v_option.price_hot,0),nullif(v_option.price_cold,0),nullif(v_option.price_blended,0),0);
    end if;
  end if;

  if p_addons is not null and jsonb_typeof(p_addons)<>'array' then raise exception 'Add-ons must be an array'; end if;
  for v_addon in select value from jsonb_array_elements(coalesce(p_addons,'[]'::jsonb)) loop
    v_option_name:=btrim(coalesce(v_addon #>> '{}',''));
    if v_option_name='' then raise exception 'Invalid add-on'; end if;
    select * into v_option from public.menu where category='Add On'
      and lower(name)=lower(v_option_name) and available=true
      and coalesce(is_archived,false)=false limit 1;
    if not found then raise exception 'Selected add-on is unavailable: %',v_option_name; end if;
    v_price:=v_price+coalesce(nullif(v_option.price_hot,0),nullif(v_option.price_cold,0),nullif(v_option.price_blended,0),0);
  end loop;
  return round(v_price,2);
end;
$$;
revoke all on function public.bulk_menu_unit_price(text,text,text,jsonb) from public, anon, authenticated;

create or replace function public.save_bulk_cart(p_cart_token text,p_items jsonb)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public
as $$
declare
  v_item jsonb; v_canonical jsonb:='[]'::jsonb; v_name text;
  v_qty integer; v_price numeric(12,2); v_total integer:=0;
begin
  if p_cart_token is null or length(p_cart_token)<40 then raise exception 'Invalid cart token'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'Cart items must be an array'; end if;
  if jsonb_array_length(p_items)>100 then raise exception 'Too many distinct cart items'; end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_name:=btrim(coalesce(v_item->>'name',''));
    v_qty:=coalesce((v_item->>'quantity')::integer,0);
    if v_name='' or v_qty<1 or v_qty>500 then raise exception 'Invalid cart item'; end if;
    v_price:=public.bulk_menu_unit_price(v_name,v_item->>'temperature',v_item->>'milk',v_item->'addons');
    v_total:=v_total+v_qty;
    v_canonical:=v_canonical||jsonb_build_array(jsonb_build_object(
      'name',v_name,'price',v_price,'quantity',v_qty,
      'temperature',coalesce(v_item->>'temperature',''),'milk',coalesce(v_item->>'milk',''),
      'addons',coalesce(v_item->'addons','[]'::jsonb),'notes',left(coalesce(v_item->>'notes',''),500),
      'image',coalesce(v_item->>'image','')));
  end loop;
  insert into public.bulk_carts(cart_token,items,updated_at,expires_at)
  values(p_cart_token,v_canonical,now(),now()+interval '30 days')
  on conflict(cart_token) do update set items=excluded.items,updated_at=now(),expires_at=now()+interval '30 days';
  return jsonb_build_object('saved',true,'item_count',jsonb_array_length(v_canonical),'total_cups',v_total,'items',v_canonical);
end;
$$;

create or replace function public.submit_bulk_order(
  p_cart_token text,p_customer_name text,p_customer_email text,p_customer_phone text,
  p_pickup_date date,p_pickup_time time without time zone
) returns table(request_number text,tracking_token text,estimated_total numeric,status text)
language plpgsql security definer
set search_path=pg_catalog,public
as $$
declare
  v_items jsonb; v_item jsonb; v_order_id uuid; v_ref text; v_track text;
  v_qty integer; v_cups integer:=0; v_total numeric(12,2):=0;
  v_name text; v_price numeric(12,2);
begin
  if p_cart_token is null or length(p_cart_token)<40 then raise exception 'Invalid cart token'; end if;
  if nullif(btrim(p_customer_name),'') is null then raise exception 'Customer name is required'; end if;
  if p_customer_email !~* '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$' then raise exception 'Valid email is required'; end if;
  if p_customer_phone !~ '^[0-9]{9,12}$' then raise exception 'Phone must contain 9 to 12 digits'; end if;
  if p_pickup_date<current_date+7 then raise exception 'Pickup must be at least 7 days in advance'; end if;
  if p_pickup_time is null then raise exception 'Pickup time is required'; end if;
  select c.items into v_items from public.bulk_carts c
  where c.cart_token=p_cart_token and c.expires_at>now() for update;
  if v_items is null or jsonb_array_length(v_items)=0 then raise exception 'Bulk cart is empty'; end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_name:=btrim(coalesce(v_item->>'name','')); v_qty:=coalesce((v_item->>'quantity')::integer,0);
    if v_qty<1 or v_qty>500 then raise exception 'Cart contains an invalid quantity'; end if;
    v_price:=public.bulk_menu_unit_price(v_name,v_item->>'temperature',v_item->>'milk',v_item->'addons');
    v_cups:=v_cups+v_qty; v_total:=v_total+round(v_price*v_qty,2);
  end loop;
  if v_cups<20 then raise exception 'Bulk orders require at least 20 cups'; end if;

  v_ref:='B-'||to_char(current_date,'YYMMDD')||'-'||upper(substr(encode(extensions.gen_random_bytes(4),'hex'),1,6));
  v_track:=encode(extensions.gen_random_bytes(32),'hex');
  insert into public.bulk_orders(request_number,tracking_token,customer_name,customer_email,customer_phone,pickup_date,pickup_time,estimated_total,total_cups)
  values(v_ref,v_track,btrim(p_customer_name),lower(btrim(p_customer_email)),
    case when left(btrim(p_customer_phone),1)='0' then '+6'||btrim(p_customer_phone) else '+60'||btrim(p_customer_phone) end,
    p_pickup_date,p_pickup_time,round(v_total,2),v_cups) returning id into v_order_id;
  for v_item in select value from jsonb_array_elements(v_items) loop
    v_name:=btrim(coalesce(v_item->>'name','')); v_qty:=(v_item->>'quantity')::integer;
    v_price:=public.bulk_menu_unit_price(v_name,v_item->>'temperature',v_item->>'milk',v_item->'addons');
    insert into public.bulk_order_items(bulk_order_id,menu_item_name,quantity,unit_price,line_total,options)
    values(v_order_id,v_name,v_qty,v_price,round(v_price*v_qty,2),
      jsonb_build_object('temperature',coalesce(v_item->>'temperature',''),'milk',coalesce(v_item->>'milk',''),
        'addons',coalesce(v_item->'addons','[]'::jsonb),'notes',coalesce(v_item->>'notes','')));
  end loop;
  delete from public.bulk_carts where cart_token=p_cart_token;
  return query select b.request_number,b.tracking_token,b.estimated_total,b.status from public.bulk_orders b where b.id=v_order_id;
end;
$$;