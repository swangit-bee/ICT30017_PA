-- Keep the migration history reproducible: pgcrypto is installed in the extensions schema.
create or replace function public.submit_bulk_order(
  p_cart_token text,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_pickup_date date,
  p_pickup_time time
)
returns table(request_number text, tracking_token text, estimated_total numeric, status text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_items jsonb;
  v_item jsonb;
  v_order_id uuid;
  v_ref text;
  v_track text;
  v_qty integer;
  v_cups integer := 0;
  v_total numeric(12,2) := 0;
  v_name text;
  v_price numeric(12,2);
begin
  if p_cart_token is null or length(p_cart_token) < 40 then raise exception 'Invalid cart token'; end if;
  if nullif(btrim(p_customer_name),'') is null then raise exception 'Customer name is required'; end if;
  if p_customer_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Valid email is required'; end if;
  if p_customer_phone !~ '^[0-9]{9,12}$' then raise exception 'Phone must contain 9 to 12 digits'; end if;
  if p_pickup_date < current_date + 7 then raise exception 'Pickup must be at least 7 days in advance'; end if;
  if p_pickup_time is null then raise exception 'Pickup time is required'; end if;

  select c.items into v_items from public.bulk_carts c
  where c.cart_token=p_cart_token and c.expires_at>now() for update;
  if v_items is null or jsonb_array_length(v_items)=0 then raise exception 'Bulk cart is empty'; end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_name:=btrim(coalesce(v_item->>'name',''));
    v_qty:=coalesce((v_item->>'quantity')::integer,0);
    v_price:=coalesce((v_item->>'price')::numeric,-1);
    if v_qty<1 or v_price<0 or not exists(
      select 1 from public.menu m where lower(m.name)=lower(v_name)
      and m.available=true and coalesce(m.is_archived,false)=false
    ) then raise exception 'Cart contains an invalid or unavailable item'; end if;
    v_cups:=v_cups+v_qty;
    v_total:=v_total+round(v_price*v_qty,2);
  end loop;
  if v_cups<20 then raise exception 'Bulk orders require at least 20 cups'; end if;

  v_ref:='B-'||to_char(current_date,'YYMMDD')||'-'||upper(substr(encode(extensions.gen_random_bytes(4),'hex'),1,6));
  v_track:=encode(extensions.gen_random_bytes(32),'hex');

  insert into public.bulk_orders(
    request_number,tracking_token,customer_name,customer_email,customer_phone,
    pickup_date,pickup_time,estimated_total,total_cups
  ) values (
    v_ref,v_track,btrim(p_customer_name),lower(btrim(p_customer_email)),
    case when left(btrim(p_customer_phone),1)='0' then '+6'||btrim(p_customer_phone) else '+60'||btrim(p_customer_phone) end,
    p_pickup_date,p_pickup_time,round(v_total,2),v_cups
  ) returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_name:=btrim(coalesce(v_item->>'name',''));
    v_qty:=(v_item->>'quantity')::integer;
    v_price:=(v_item->>'price')::numeric;
    insert into public.bulk_order_items(bulk_order_id,menu_item_name,quantity,unit_price,line_total,options)
    values(
      v_order_id,v_name,v_qty,v_price,round(v_price*v_qty,2),
      jsonb_build_object(
        'temperature',coalesce(v_item->>'temperature',''),
        'milk',coalesce(v_item->>'milk',''),
        'addons',coalesce(v_item->'addons','[]'::jsonb),
        'notes',coalesce(v_item->>'notes','')
      )
    );
  end loop;

  delete from public.bulk_carts where cart_token=p_cart_token;
  return query select b.request_number,b.tracking_token,b.estimated_total,b.status
  from public.bulk_orders b where b.id=v_order_id;
end;
$$;
