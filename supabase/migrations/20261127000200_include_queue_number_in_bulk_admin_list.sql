CREATE OR REPLACE FUNCTION public.admin_list_bulk_orders(p_status text DEFAULT 'pending_approval'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_result jsonb;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select coalesce(jsonb_agg(row_data order by created_at desc), '[]'::jsonb)
  into v_result
  from (
    select b.id,b.request_number,b.customer_name,b.customer_email,b.customer_phone,
      b.pickup_date,b.pickup_time,b.queue_number,b.estimated_total,b.total_cups,b.status,
      b.rejection_reason,b.created_at,
      (select n.status from public.bulk_whatsapp_notifications n
       where n.request_number=b.request_number order by n.created_at desc limit 1) as whatsapp_status,
      (select n.error_message from public.bulk_whatsapp_notifications n
       where n.request_number=b.request_number order by n.created_at desc limit 1) as whatsapp_error,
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
$function$;
