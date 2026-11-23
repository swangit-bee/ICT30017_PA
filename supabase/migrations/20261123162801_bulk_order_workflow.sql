-- Dedicated Supabase-backed bulk ordering workflow.
-- Customer access is token-based; raw tables are not exposed to browser roles.

create table if not exists public.bulk_carts (
  cart_token text primary key,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  constraint bulk_carts_items_array check (jsonb_typeof(items) = 'array')
);

create table if not exists public.bulk_orders (
  id uuid primary key default gen_random_uuid(),
  request_number text not null unique,
  tracking_token text not null unique,
  customer_name text not null,
  customer_email text not null,
  customer_phone text not null,
  pickup_date date not null,
  pickup_time time not null,
  estimated_total numeric(12,2) not null default 0 check (estimated_total >= 0),
  total_cups integer not null check (total_cups >= 20),
  status text not null default 'pending_approval'
    check (status in ('pending_approval','approved','rejected')),
  rejection_reason text,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bulk_order_items (
  id uuid primary key default gen_random_uuid(),
  bulk_order_id uuid not null references public.bulk_orders(id) on delete cascade,
  menu_item_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  options jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_bulk_orders_created_at on public.bulk_orders(created_at desc);
create index if not exists idx_bulk_orders_status on public.bulk_orders(status);
create index if not exists idx_bulk_order_items_order on public.bulk_order_items(bulk_order_id);

alter table public.bulk_carts enable row level security;
alter table public.bulk_orders enable row level security;
alter table public.bulk_order_items enable row level security;

revoke all on public.bulk_carts, public.bulk_orders, public.bulk_order_items from anon, authenticated;
grant usage on schema public to anon, authenticated;

create or replace function public.save_bulk_cart(p_cart_token text, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_item jsonb;
  v_name text;
  v_qty integer;
  v_price numeric(12,2);
  v_total integer := 0;
begin
  if p_cart_token is null or length(p_cart_token) < 40 then
    raise exception 'Invalid cart token';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Cart items must be an array';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'Too many distinct cart items';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_name := btrim(coalesce(v_item->>'name',''));
    v_qty := coalesce((v_item->>'quantity')::integer, 0);
    v_price := coalesce((v_item->>'price')::numeric, -1);
    if v_name = '' or v_qty < 1 or v_price < 0 then
      raise exception 'Invalid cart item';
    end if;
    if not exists (
      select 1 from public.menu m
      where lower(m.name) = lower(v_name)
        and m.available = true and coalesce(m.is_archived,false) = false
    ) then
      raise exception 'A selected menu item is no longer available: %', v_name;
    end if;
    v_total := v_total + v_qty;
  end loop;

  insert into public.bulk_carts(cart_token, items, updated_at, expires_at)
  values (p_cart_token, p_items, now(), now() + interval '30 days')
  on conflict (cart_token) do update
    set items = excluded.items,
        updated_at = now(),
        expires_at = now() + interval '30 days';

  return jsonb_build_object('saved', true, 'item_count', jsonb_array_length(p_items), 'total_cups', v_total);
end;
$$;

create or replace function public.get_bulk_cart(p_cart_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_items jsonb;
begin
  if p_cart_token is null or length(p_cart_token) < 40 then
    raise exception 'Invalid cart token';
  end if;
  select c.items into v_items
  from public.bulk_carts c
  where c.cart_token = p_cart_token and c.expires_at > now();
  return coalesce(v_items, '[]'::jsonb);
end;
$$;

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
  where c.cart_token = p_cart_token and c.expires_at > now()
  for update;
  if v_items is null or jsonb_array_length(v_items) = 0 then raise exception 'Bulk cart is empty'; end if;

  for v_item in select value from jsonb_array_elements(v_items)
  loop
    v_name := btrim(coalesce(v_item->>'name',''));
    v_qty := coalesce((v_item->>'quantity')::integer,0);
    v_price := coalesce((v_item->>'price')::numeric,-1);
    if v_qty < 1 or v_price < 0 or not exists (
      select 1 from public.menu m where lower(m.name)=lower(v_name)
      and m.available=true and coalesce(m.is_archived,false)=false
    ) then raise exception 'Cart contains an invalid or unavailable item'; end if;
    v_cups := v_cups + v_qty;
    v_total := v_total + round(v_price * v_qty,2);
  end loop;
  if v_cups < 20 then raise exception 'Bulk orders require at least 20 cups'; end if;

  v_ref := 'B-' || to_char(current_date,'YYMMDD') || '-' || upper(substr(encode(extensions.gen_random_bytes(4),'hex'),1,6));
  v_track := encode(extensions.gen_random_bytes(32),'hex');

  insert into public.bulk_orders(
    request_number,tracking_token,customer_name,customer_email,customer_phone,
    pickup_date,pickup_time,estimated_total,total_cups
  ) values (
    v_ref,v_track,btrim(p_customer_name),lower(btrim(p_customer_email)),
    case when left(btrim(p_customer_phone),1)='0' then '+6'||btrim(p_customer_phone)
         else '+60'||btrim(p_customer_phone) end,
    p_pickup_date,p_pickup_time,round(v_total,2),v_cups
  ) returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(v_items)
  loop
    v_name := btrim(coalesce(v_item->>'name',''));
    v_qty := (v_item->>'quantity')::integer;
    v_price := (v_item->>'price')::numeric;
    insert into public.bulk_order_items(
      bulk_order_id,menu_item_name,quantity,unit_price,line_total,options
    ) values (
      v_order_id,v_name,v_qty,v_price,round(v_price*v_qty,2),
      jsonb_build_object(
        'temperature',coalesce(v_item->>'temperature',''),
        'milk',coalesce(v_item->>'milk',''),
        'addons',coalesce(v_item->'addons','[]'::jsonb),
        'notes',coalesce(v_item->>'notes','')
      )
    );
  end loop;

  delete from public.bulk_carts where cart_token = p_cart_token;
  return query select b.request_number,b.tracking_token,b.estimated_total,b.status
  from public.bulk_orders b where b.id=v_order_id;
end;
$$;

create or replace function public.get_bulk_order_status(p_request_number text,p_tracking_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_result jsonb;
begin
  if p_request_number is null or p_tracking_token is null then return null; end if;
  select jsonb_build_object(
    'request_number',b.request_number,'customer_name',b.customer_name,
    'pickup_date',b.pickup_date,'pickup_time',b.pickup_time,
    'estimated_total',b.estimated_total,'status',b.status,
    'rejection_reason',b.rejection_reason,
    'items',coalesce((
      select jsonb_agg(jsonb_build_object(
        'name',i.menu_item_name,'quantity',i.quantity,
        'price',i.unit_price,'line_total',i.line_total,'options',i.options
      ) order by i.created_at)
      from public.bulk_order_items i where i.bulk_order_id=b.id
    ),'[]'::jsonb)
  ) into v_result
  from public.bulk_orders b
  where b.request_number=p_request_number and b.tracking_token=p_tracking_token;
  return v_result;
end;
$$;

create or replace function public.admin_list_bulk_orders(p_status text default 'pending_approval')
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_result jsonb;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select coalesce(jsonb_agg(row_data order by created_at desc),'[]'::jsonb)
  into v_result
  from (
    select b.id,b.request_number,b.customer_name,b.customer_email,b.customer_phone,
      b.pickup_date,b.pickup_time,b.estimated_total,b.total_cups,b.status,
      b.rejection_reason,b.created_at,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'name',i.menu_item_name,'quantity',i.quantity,'price',i.unit_price,
          'line_total',i.line_total,'options',i.options
        ) order by i.created_at)
        from public.bulk_order_items i where i.bulk_order_id=b.id
      ),'[]'::jsonb) as items
    from public.bulk_orders b
    where p_status is null or p_status='all' or b.status=p_status
  ) row_data;
  return v_result;
end;
$$;

create or replace function public.admin_review_bulk_order(
  p_request_number text,p_decision text,p_rejection_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_order public.bulk_orders%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Invalid review decision'; end if;
  if p_decision='rejected' and nullif(btrim(p_rejection_reason),'') is null then
    raise exception 'Please provide a rejection reason';
  end if;
  update public.bulk_orders b
  set status=p_decision,
      rejection_reason=case when p_decision='rejected' then btrim(p_rejection_reason) else null end,
      reviewed_at=now(),reviewed_by=auth.uid(),updated_at=now()
  where b.request_number=p_request_number and b.status='pending_approval'
  returning b.* into v_order;
  if not found then raise exception 'Request not found or already reviewed'; end if;
  return jsonb_build_object(
    'request_number',v_order.request_number,'customer_name',v_order.customer_name,
    'customer_phone',v_order.customer_phone,'pickup_date',v_order.pickup_date,
    'status',v_order.status,'rejection_reason',v_order.rejection_reason
  );
end;
$$;

revoke all on function public.save_bulk_cart(text,jsonb) from public;
revoke all on function public.get_bulk_cart(text) from public;
revoke all on function public.submit_bulk_order(text,text,text,text,date,time) from public;
revoke all on function public.get_bulk_order_status(text,text) from public;
revoke all on function public.admin_list_bulk_orders(text) from public;
revoke all on function public.admin_review_bulk_order(text,text,text) from public;

grant execute on function public.save_bulk_cart(text,jsonb) to anon, authenticated;
grant execute on function public.get_bulk_cart(text) to anon, authenticated;
grant execute on function public.submit_bulk_order(text,text,text,text,date,time) to anon, authenticated;
grant execute on function public.get_bulk_order_status(text,text) to anon, authenticated;
grant execute on function public.admin_list_bulk_orders(text) to authenticated;
grant execute on function public.admin_review_bulk_order(text,text,text) to authenticated;
