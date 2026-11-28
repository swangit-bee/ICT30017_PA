create or replace function public.extend_order_preparation_time(p_order_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_current_status public.order_status;
  v_current_minutes integer;
  v_current_ready_at timestamptz;
  v_now timestamptz;
begin
  if auth.uid() is null or not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to extend order preparation time'
      using errcode = '42501';
  end if;

  v_now := pg_catalog.clock_timestamp();

  select
    o.status,
    coalesce(o.estimated_minutes, 0),
    o.estimated_ready_at
  into
    v_current_status,
    v_current_minutes,
    v_current_ready_at
  from public.orders as o
  where o.id = p_order_id
    and o.payment_status = 'paid'
  for update;

  if not found then
    raise exception 'Paid order not found'
      using errcode = 'P0002';
  end if;

  if v_current_status is distinct from 'preparing'::public.order_status then
    raise exception 'Preparation time can only be extended while an order is Preparing'
      using errcode = '22023';
  end if;

  if v_current_minutes >= 240 then
    raise exception 'Estimated preparation time cannot exceed 240 minutes'
      using errcode = '22023';
  end if;

  update public.orders as o
  set
    estimated_minutes = v_current_minutes + 1,
    estimated_ready_at = greatest(coalesce(v_current_ready_at, v_now), v_now) + interval '1 minute',
    updated_by = auth.uid(),
    updated_at = v_now
  where o.id = p_order_id;
end;
$function$;

revoke all on function public.extend_order_preparation_time(bigint) from public;
revoke all on function public.extend_order_preparation_time(bigint) from anon;
grant execute on function public.extend_order_preparation_time(bigint) to authenticated;