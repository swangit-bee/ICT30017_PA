-- Expose customer contact fields to the authenticated staff bulk-order details RPC.
-- Keep the existing eligibility checks, ordering, checklist and status behaviour unchanged.
do $migration$
declare
  v_def text;
  v_old constant text := $old$'request_number',b.request_number,'queue_number',b.queue_number,'customer_name',b.customer_name,$old$;
  v_new constant text := $new$'request_number',b.request_number,'queue_number',b.queue_number,'customer_name',b.customer_name,
    'customer_email',b.customer_email,'customer_phone',b.customer_phone,$new$;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='get_staff_bulk_orders_live'
    and pg_get_function_identity_arguments(p.oid)='p_completed boolean';
  if v_def is null then
    raise exception 'get_staff_bulk_orders_live(boolean) was not found';
  end if;
  if position(v_new in v_def)>0 then
    raise notice 'Customer contact fields are already present';
    return;
  end if;
  if length(v_def)-length(replace(v_def,v_old,'')) <> length(v_old) then
    raise exception 'Unexpected get_staff_bulk_orders_live definition; review before applying';
  end if;
  execute replace(v_def,v_old,v_new);
end
$migration$;
