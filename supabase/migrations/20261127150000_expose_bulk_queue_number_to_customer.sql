-- Expose the existing verified bulk-order queue number to the customer tracking page.
-- Queue generation remains handled by assign_bulk_order_queue_number().

create or replace function public.get_bulk_order_status(
  p_request_number text,
  p_tracking_token text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_result jsonb;
begin
  if p_request_number is null or p_tracking_token is null then
    return null;
  end if;

  select jsonb_build_object(
    'request_number', b.request_number,
    'queue_number', b.queue_number,
    'customer_name', b.customer_name,
    'pickup_date', b.pickup_date,
    'pickup_time', b.pickup_time,
    'estimated_total', b.estimated_total,
    'status', b.status,
    'payment_status', b.payment_status,
    'preparation_status',
      case
        when public.bulk_preparation_eligible(b.id)
          then public.bulk_preparation_current(b.id)
        else null
      end,
    'paid_at', b.paid_at,
    'rejection_reason', b.rejection_reason,
    'items', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'name', i.menu_item_name,
            'quantity', i.quantity,
            'price', i.unit_price,
            'line_total', i.line_total,
            'options', i.options
          )
          order by i.created_at
        )
        from public.bulk_order_items i
        where i.bulk_order_id = b.id
      ),
      '[]'::jsonb
    )
  )
  into v_result
  from public.bulk_orders b
  where b.request_number = p_request_number
    and b.tracking_token = p_tracking_token;

  return v_result;
end;
$function$;
