-- Add the queue number to the staff-only bulk-order RPC without changing its
-- signature, filters, payment checks, item data or authorization.
do $migration$
declare
  v_def text;
  v_anchor constant text := $anchor$'request_number',b.request_number,$anchor$;
begin
  select pg_get_functiondef('public.get_staff_bulk_orders_live(boolean)'::regprocedure)
    into v_def;
  if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
    raise exception 'Unexpected get_staff_bulk_orders_live definition; review before applying';
  end if;
  execute replace(
    v_def,
    v_anchor,
    v_anchor || $extra$'queue_number',b.queue_number,$extra$
  );
end
$migration$;
