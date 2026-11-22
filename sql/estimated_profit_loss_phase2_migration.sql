-- M Coffee P&L Phase 2
-- Creates finance-only tables and admin-checked RPCs.
-- Intentionally leaves RLS disabled as requested, but revokes all direct
-- table access from PUBLIC/anon/authenticated. Browser access is RPC-only.
-- Existing historical order items are NOT backfilled.

begin;

create table if not exists public.menu_costs (
  menu_item_id text primary key references public.menu(id) on update cascade on delete restrict,
  cost_price numeric(10,2) not null check (cost_price >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.order_item_costs (
  order_item_id uuid primary key references public.order_items(id) on delete cascade,
  menu_item_id text,
  cost_price numeric(10,2) not null check (cost_price >= 0),
  captured_at timestamptz not null default now()
);

create table if not exists public.operating_expenses (
  id bigint generated always as identity primary key,
  expense_date date not null,
  category text not null check (category in (
    'Ingredients','Utilities','Rent','Staff Wages','Packaging',
    'Marketing','Maintenance','Other'
  )),
  description text not null,
  amount numeric(10,2) not null check (amount > 0),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_operating_expenses_date
  on public.operating_expenses(expense_date desc);
create index if not exists idx_order_item_costs_menu_item
  on public.order_item_costs(menu_item_id);

-- Capture the configured unit cost when a future order item is inserted.
-- Existing items are intentionally untouched; snapshots are immutable records.
create or replace function public.finance_capture_order_item_cost()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $
declare
  v_base_cost numeric(10,2);
  v_addon_cost numeric(10,2) := 0;
  v_option_name text;
  v_match_count integer;
  v_option_cost numeric(10,2);
  v_cost_complete boolean := true;
begin
  -- A historical line is costed only when its base item and every selected
  -- paid/free add-on have a configured unit cost. Never assume missing costs are zero.
  if new.menu_item_id is null then
    return new;
  end if;

  select mc.cost_price
    into v_base_cost
  from public.menu_costs mc
  where mc.menu_item_id = new.menu_item_id;

  if v_base_cost is null then
    return new;
  end if;

  -- Customer checkout stores customisations as options.milk (text) and
  -- options.addons (text array). Resolve them to Add On menu rows by exact
  -- case-insensitive name because the current cart payload does not send IDs.
  for v_option_name in
    select nullif(btrim(new.options->>'milk'), '')
    where nullif(btrim(new.options->>'milk'), '') is not null
    union all
    select nullif(btrim(value), '')
    from jsonb_array_elements_text(
      case
        when jsonb_typeof(new.options->'addons') = 'array' then new.options->'addons'
        else '[]'::jsonb
      end
    ) as addon(value)
    where nullif(btrim(value), '') is not null
  loop
    select count(*)::integer, min(mc.cost_price)
      into v_match_count, v_option_cost
    from public.menu m
    join public.menu_costs mc on mc.menu_item_id = m.id
    where lower(btrim(m.category)) = 'add on'
      and lower(btrim(m.name)) = lower(btrim(v_option_name));

    if v_match_count <> 1 or v_option_cost is null then
      v_cost_complete := false;
      exit;
    end if;

    v_addon_cost := v_addon_cost + v_option_cost;
  end loop;

  if v_cost_complete then
    insert into public.order_item_costs(order_item_id,menu_item_id,cost_price)
    values(new.id,new.menu_item_id,round(v_base_cost + v_addon_cost, 2))
    on conflict(order_item_id) do nothing;
  end if;

  return new;
end;
$;

drop trigger if exists trg_finance_capture_order_item_cost on public.order_items;
create trigger trg_finance_capture_order_item_cost
after insert on public.order_items
for each row execute function public.finance_capture_order_item_cost();


-- No RLS policies are introduced. Finance tables are not directly accessible
-- to browser roles; only the checked RPCs below can read/write them.
alter table public.menu_costs disable row level security;
alter table public.order_item_costs disable row level security;
alter table public.operating_expenses disable row level security;

revoke all on table public.menu_costs, public.order_item_costs, public.operating_expenses
  from public, anon, authenticated;
revoke all on sequence public.operating_expenses_id_seq from public, anon, authenticated;

-- Extend the existing checkout RPC compatibly: older clients may omit
-- menu_item_id, while updated clients pass the stable public.menu.id.
-- Existing price calculation and response shape are deliberately unchanged.
create or replace function public.create_customer_order(
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_pickup_mode text,
  p_pickup_time timestamp with time zone,
  p_payment_method text,
  p_payment_details jsonb,
  p_items jsonb
)
returns table(order_id bigint, order_number text, queue_number integer, tracking_token text)
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_order_id bigint;
  v_subtotal numeric(10,2) := 0;
  v_tax numeric(10,2) := 0;
  v_total numeric(10,2) := 0;
  v_item jsonb;
  v_name text;
  v_menu_item_id text;
  v_unit_price numeric(10,2);
  v_qty integer;
  v_line_total numeric(10,2);
  v_options jsonb;
  v_item_count integer := 0;
  v_estimated_minutes integer := 5;
begin
  if p_customer_name is null or btrim(p_customer_name) = '' then
    raise exception 'Customer name is required';
  end if;
  if p_customer_email is null or btrim(p_customer_email) = '' then
    raise exception 'Customer email is required';
  end if;
  if p_customer_phone is null or btrim(p_customer_phone) = '' then
    raise exception 'Customer phone is required';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one cart item is required';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_name := coalesce(v_item->>'name', '');
    v_unit_price := coalesce((v_item->>'price')::numeric, 0);
    v_qty := coalesce((v_item->>'quantity')::integer, 1);
    if v_name = '' then raise exception 'Each item must include name'; end if;
    if v_unit_price < 0 then raise exception 'Item price cannot be negative'; end if;
    if v_qty <= 0 then raise exception 'Item quantity must be > 0'; end if;
    v_subtotal := v_subtotal + round((v_unit_price * v_qty)::numeric, 2);
    v_item_count := v_item_count + v_qty;
  end loop;

  v_subtotal := round(v_subtotal, 2);
  v_total := round(v_subtotal + v_tax, 2);
  v_estimated_minutes := greatest(5, v_item_count * 5);

  insert into public.orders (
    customer_name, customer_email, customer_phone, subtotal, tax, total,
    payment_method, payment_details, pickup_mode, pickup_time, status, estimated_minutes
  )
  values (
    btrim(p_customer_name), lower(btrim(p_customer_email)), btrim(p_customer_phone),
    v_subtotal, v_tax, v_total, nullif(btrim(p_payment_method), ''),
    coalesce(p_payment_details, '{}'::jsonb),
    case when p_pickup_mode in ('asap', 'schedule') then p_pickup_mode else 'asap' end,
    p_pickup_time, 'queued', v_estimated_minutes
  )
  returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_name := coalesce(v_item->>'name', '');
    v_menu_item_id := nullif(btrim(v_item->>'menu_item_id'), '');
    v_unit_price := coalesce((v_item->>'price')::numeric, 0);
    v_qty := coalesce((v_item->>'quantity')::integer, 1);
    v_line_total := round((v_unit_price * v_qty)::numeric, 2);
    v_options := coalesce(v_item->'options', '{}'::jsonb);

    if v_menu_item_id is not null and not exists (
      select 1 from public.menu m where m.id = v_menu_item_id
    ) then
      raise exception 'Menu item ID % is invalid', v_menu_item_id;
    end if;

    insert into public.order_items (
      order_id, menu_item_id, name, unit_price, quantity, line_total, options
    )
    values (
      v_order_id, v_menu_item_id, v_name, v_unit_price, v_qty, v_line_total, v_options
    );
  end loop;

  insert into public.order_status_history (order_id, status, note, changed_by)
  values (v_order_id, 'queued', 'Order placed', auth.uid());

  return query
  select o.id, o.order_number, o.queue_number, o.tracking_token
  from public.orders o where o.id = v_order_id;
end;
$function$;

create or replace function public.finance_assert_admin()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.employees e
    where e.auth_id = auth.uid()
      and lower(e.role) = 'admin'
      and coalesce(lower(e.status), 'active') = 'active'
  ) then
    raise exception 'Finance access is restricted to active administrators'
      using errcode = '42501';
  end if;
end;
$$;

-- Drop the exact DATE overload first so deployments with older input parameter
-- names (for example p_end, p_start) cannot leave PostgREST resolving a stale
-- argument-name signature. No dependent application function should call this RPC.
drop function if exists public.finance_get_report(date, date);

create function public.finance_get_report(p_start date, p_end date)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_revenue numeric(12,2);
  v_cogs numeric(12,2);
  v_expenses numeric(12,2);
  v_item_count bigint;
  v_costed_count bigint;
  v_start_utc timestamptz;
  v_end_utc timestamptz;
begin
  perform public.finance_assert_admin();
  if p_start is null or p_end is null or p_start > p_end then
    raise exception 'A valid start and end date are required';
  end if;

  v_start_utc := p_start::timestamp at time zone 'Asia/Kuching';
  v_end_utc := (p_end + 1)::timestamp at time zone 'Asia/Kuching';

  select coalesce(sum(o.total),0)
    into v_revenue
  from public.orders o
  where o.status = 'completed'
    and o.created_at >= v_start_utc
    and o.created_at < v_end_utc;

  select count(*), count(c.order_item_id), coalesce(sum(c.cost_price * oi.quantity),0)
    into v_item_count, v_costed_count, v_cogs
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  left join public.order_item_costs c on c.order_item_id = oi.id
  where o.status = 'completed'
    and o.created_at >= v_start_utc
    and o.created_at < v_end_utc;

  select coalesce(sum(e.amount),0)
    into v_expenses
  from public.operating_expenses e
  where e.expense_date between p_start and p_end
    and e.category <> 'Ingredients';

  return jsonb_build_object(
    'completed_order_value', round(v_revenue,2),
    'cogs', round(v_cogs,2),
    'gross_profit', case when v_item_count > 0 and v_costed_count = v_item_count
      then round(v_revenue-v_cogs,2) else null end,
    'operating_expenses', round(v_expenses,2),
    'net_profit', case when v_item_count > 0 and v_costed_count = v_item_count
      then round(v_revenue-v_cogs-v_expenses,2) else null end,
    'margin_percent', case when v_revenue > 0 and v_item_count > 0 and v_costed_count = v_item_count
      then round(((v_revenue-v_cogs-v_expenses)/v_revenue)*100,2) else null end,
    'item_count', v_item_count,
    'costed_item_count', v_costed_count,
    'missing_cost_count', greatest(v_item_count-v_costed_count,0),
    'cost_coverage_percent', case when v_item_count > 0
      then round((v_costed_count::numeric/v_item_count)*100,2) else 0 end
  );
end;
$$;

create or replace function public.finance_get_menu_costs()
returns table(menu_item_id text, item_name text, category text, selling_price numeric, cost_price numeric)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.finance_assert_admin();
  return query
    select m.id, m.name, m.category,
      coalesce(m.price_cold,m.price_hot,m.price_blended,0)::numeric,
      mc.cost_price
    from public.menu m
    left join public.menu_costs mc on mc.menu_item_id=m.id
    order by m.category, m.name;
end;
$$;

create or replace function public.finance_save_menu_cost(p_menu_item_id text, p_cost_price numeric)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.finance_assert_admin();
  if p_menu_item_id is null or p_cost_price is null or p_cost_price < 0 then
    raise exception 'A menu item and non-negative cost are required';
  end if;
  if not exists (select 1 from public.menu m where m.id=p_menu_item_id) then
    raise exception 'Menu item not found';
  end if;
  insert into public.menu_costs(menu_item_id,cost_price,updated_at,updated_by)
  values(p_menu_item_id,p_cost_price,now(),auth.uid())
  on conflict(menu_item_id) do update
    set cost_price=excluded.cost_price, updated_at=now(), updated_by=auth.uid();
end;
$$;

create or replace function public.finance_list_expenses(p_start date, p_end date)
returns table(id bigint, expense_date date, category text, description text, amount numeric)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.finance_assert_admin();
  return query
    select e.id,e.expense_date,e.category,e.description,e.amount
    from public.operating_expenses e
    where e.expense_date between p_start and p_end
    order by e.expense_date desc,e.id desc;
end;
$$;

create or replace function public.finance_save_expense(
  p_expense_date date, p_category text, p_description text, p_amount numeric
)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_id bigint;
begin
  perform public.finance_assert_admin();
  if p_expense_date is null or p_category not in (
    'Ingredients','Utilities','Rent','Staff Wages','Packaging',
    'Marketing','Maintenance','Other'
  ) or nullif(btrim(p_description),'') is null or p_amount is null or p_amount <= 0 then
    raise exception 'Please provide a valid date, category, description and positive amount';
  end if;
  insert into public.operating_expenses(expense_date,category,description,amount,created_by)
  values(p_expense_date,p_category,btrim(p_description),round(p_amount,2),auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.finance_delete_expense(p_expense_id bigint)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.finance_assert_admin();
  delete from public.operating_expenses where id=p_expense_id;
  if not found then raise exception 'Expense not found'; end if;
end;
$$;

create or replace function public.finance_update_expense(
  p_expense_id bigint,
  p_expense_date date,
  p_category text,
  p_description text,
  p_amount numeric
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $
begin
  perform public.finance_assert_admin();
  if p_expense_id is null or p_expense_date is null
    or p_category not in ('Ingredients','Utilities','Rent','Staff Wages','Packaging','Marketing','Maintenance','Other')
    or nullif(btrim(p_description),'') is null
    or p_amount is null or p_amount <= 0 then
    raise exception 'Please provide a valid expense ID, date, category, description and positive amount';
  end if;

  update public.operating_expenses
  set expense_date = p_expense_date,
      category = p_category,
      description = btrim(p_description),
      amount = round(p_amount,2),
      updated_at = now()
  where id = p_expense_id;

  if not found then raise exception 'Expense not found'; end if;
end;
$;

create or replace function public.finance_get_expense_breakdown(p_start date, p_end date)
returns table(category text, expense_count bigint, amount numeric)
language plpgsql
security definer
set search_path = pg_catalog, public
as $
begin
  perform public.finance_assert_admin();
  if p_start is null or p_end is null or p_start > p_end then
    raise exception 'A valid start and end date are required';
  end if;

  return query
  select e.category, count(*)::bigint, round(sum(e.amount),2)
  from public.operating_expenses e
  where e.expense_date between p_start and p_end
    and e.category <> 'Ingredients'
  group by e.category
  order by sum(e.amount) desc, e.category;
end;
$;

-- Restrict execution explicitly. SECURITY DEFINER RPCs perform their own
-- active-admin check; no finance table grants are given to browser roles.
revoke all on function public.finance_assert_admin() from public, anon, authenticated;
revoke all on function public.finance_capture_order_item_cost() from public, anon, authenticated;
revoke all on function public.finance_get_report(date,date) from public, anon, authenticated;
revoke all on function public.finance_get_menu_costs() from public, anon, authenticated;
revoke all on function public.finance_save_menu_cost(text,numeric) from public, anon, authenticated;
revoke all on function public.finance_list_expenses(date,date) from public, anon, authenticated;
revoke all on function public.finance_save_expense(date,text,text,numeric) from public, anon, authenticated;
revoke all on function public.finance_delete_expense(bigint) from public, anon, authenticated;
revoke all on function public.finance_update_expense(bigint,date,text,text,numeric) from public, anon, authenticated;
revoke all on function public.finance_get_expense_breakdown(date,date) from public, anon, authenticated;

grant execute on function public.finance_get_report(date,date) to authenticated;
grant execute on function public.finance_get_menu_costs() to authenticated;
grant execute on function public.finance_save_menu_cost(text,numeric) to authenticated;
grant execute on function public.finance_list_expenses(date,date) to authenticated;
grant execute on function public.finance_save_expense(date,text,text,numeric) to authenticated;
grant execute on function public.finance_delete_expense(bigint) to authenticated;
grant execute on function public.finance_update_expense(bigint,date,text,text,numeric) to authenticated;
grant execute on function public.finance_get_expense_breakdown(date,date) to authenticated;

commit;

-- Refresh PostgREST after the finance RPC signatures and grants are committed.
notify pgrst, 'reload schema';
