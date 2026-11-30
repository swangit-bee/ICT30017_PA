-- Admin permanent menu deletion while preserving historical order and cost snapshots.
-- Applied to the Smart M Coffee Supabase project.
create or replace function public.admin_delete_menu_item_preserving_history(p_menu_item_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_item_name text;
  v_order_items_detached integer := 0;
  v_cost_rows_detached integer := 0;
  v_menu_cost_rows_removed integer := 0;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an active Owner/Admin can permanently delete menu items'
      using errcode = '42501';
  end if;

  select name into v_item_name
  from public.menu
  where id = p_menu_item_id
  for update;

  if not found then
    raise exception 'Menu item not found';
  end if;

  delete from public.menu_costs
  where menu_item_id = p_menu_item_id;
  get diagnostics v_menu_cost_rows_removed = row_count;

  update public.order_items
  set menu_item_id = null
  where menu_item_id = p_menu_item_id;
  get diagnostics v_order_items_detached = row_count;

  update public.order_item_costs
  set menu_item_id = null
  where menu_item_id = p_menu_item_id;
  get diagnostics v_cost_rows_detached = row_count;

  delete from public.menu
  where id = p_menu_item_id;

  return jsonb_build_object(
    'deleted', true,
    'item_name', v_item_name,
    'order_items_preserved', v_order_items_detached,
    'historical_cost_rows_preserved', v_cost_rows_detached,
    'current_menu_cost_rows_removed', v_menu_cost_rows_removed
  );
end;
$function$;

revoke all on function public.admin_delete_menu_item_preserving_history(text) from public, anon;
grant execute on function public.admin_delete_menu_item_preserving_history(text) to authenticated;
