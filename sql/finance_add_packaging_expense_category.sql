-- Add Packaging as a supported operating expense category.
-- Applied to the Smart M Coffee Supabase project as migration
-- 2026112315xxxx_finance_add_packaging_expense_category.
-- Ingredient purchases are intentionally not an operating-expense category:
-- ingredient costs are represented in menu/order-item COGS snapshots.

begin;

alter table public.operating_expenses
  drop constraint if exists operating_expenses_category_check;

alter table public.operating_expenses
  add constraint operating_expenses_category_check
  check (category = any (array[
    'Utilities'::text,
    'Rent'::text,
    'Staff Wages'::text,
    'Packaging'::text,
    'Marketing'::text,
    'Maintenance'::text,
    'Other'::text
  ]));

create or replace function public.finance_save_expense(
  p_expense_date date,
  p_category text,
  p_description text,
  p_amount numeric
)
returns bigint
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_id bigint;
begin
  perform public.finance_assert_admin();

  if p_expense_date is null
     or p_category is null
     or p_category not in ('Utilities','Rent','Staff Wages','Packaging','Marketing','Maintenance','Other')
     or nullif(btrim(p_description), '') is null
     or p_amount is null
     or p_amount <= 0 then
    raise exception 'Provide a valid date, category, description and positive amount';
  end if;

  insert into public.operating_expenses(expense_date, category, description, amount, created_by)
  values (p_expense_date, p_category, btrim(p_description), round(p_amount, 2), auth.uid())
  returning id into v_id;

  return v_id;
end;
$function$;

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
set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.finance_assert_admin();

  if p_expense_date is null
     or p_category is null
     or p_category not in ('Utilities','Rent','Staff Wages','Packaging','Marketing','Maintenance','Other')
     or nullif(btrim(p_description), '') is null
     or p_amount is null
     or p_amount <= 0 then
    raise exception 'Provide a valid date, category, description and positive amount';
  end if;

  update public.operating_expenses
  set expense_date = p_expense_date,
      category = p_category,
      description = btrim(p_description),
      amount = round(p_amount, 2),
      updated_at = now()
  where id = p_expense_id;

  if not found then
    raise exception 'Expense not found';
  end if;
end;
$function$;

commit;
