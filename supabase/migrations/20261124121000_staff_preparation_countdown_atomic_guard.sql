-- Keep the staff status transition and preparation countdown in one transaction.
-- The paid-order guard and optimistic status check remain enforced.

create or replace function public.set_order_status(
  p_order_id bigint,
  p_status public.order_status,
  p_note text,
  p_expected_current_status public.order_status
)
returns table (
  id bigint,
  status public.order_status,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_previous public.order_status;
  v_payment_status text;
  v_estimated_minutes integer;
  v_is_admin boolean := public.is_admin();
  v_staff_allowed boolean;
begin
  select exists (
    select 1
    from public.employees e
    where e.auth_id = auth.uid()
      and lower(coalesce(e.role, '')) = 'staff'
      and lower(coalesce(e.status, '')) in ('active', 'approved')
      and coalesce(e.dashboard_access, false) = true
  )
  into v_staff_allowed;

  if not (v_is_admin or v_staff_allowed) then
    raise exception 'Not authorized to update orders' using errcode = '42501';
  end if;

  if p_expected_current_status is null then
    raise exception 'Refresh this order and retry: expected current status is required' using errcode = '22023';
  end if;

  if p_status is null then
    raise exception 'A target order status is required' using errcode = '22023';
  end if;

  -- Lock the order so payment, current status, and countdown are evaluated
  -- against one consistent row version.
  select o.status, o.payment_status, o.estimated_minutes
    into v_previous, v_payment_status, v_estimated_minutes
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_previous is distinct from p_expected_current_status then
    raise exception 'Order status changed from % to %. Refresh the order before trying again.',
      p_expected_current_status, v_previous using errcode = '40001';
  end if;

  if p_status = v_previous then
    return query
      select o.id, o.status, o.updated_at
      from public.orders o
      where o.id = p_order_id;
    return;
  end if;

  -- Preserve the existing payment protection for every kitchen transition.
  if v_payment_status is distinct from 'paid' then
    raise exception 'This order is not paid. It cannot enter the kitchen workflow.' using errcode = '23514';
  end if;

  if p_status = 'cancelled' then
    if not v_is_admin then
      raise exception 'Only Owner/Admin can cancel orders' using errcode = '42501';
    end if;

    if nullif(btrim(p_note), '') is null then
      raise exception 'A cancellation reason is required' using errcode = '22023';
    end if;
  end if;

  if not (
    (v_previous = 'queued' and p_status = 'preparing')
    or (v_previous = 'preparing' and p_status = 'ready')
    or (v_previous = 'ready' and p_status = 'completed')
    or (v_is_admin and v_previous in ('queued', 'preparing', 'ready') and p_status = 'cancelled')
  ) then
    raise exception 'Invalid order status transition: % to %', v_previous, p_status using errcode = '22023';
  end if;

  if p_status = 'preparing' then
    -- Start the countdown atomically with Queued -> Preparing.
    -- estimated_minutes already has a database default of five minutes.
    v_estimated_minutes := greatest(0, least(240, coalesce(v_estimated_minutes, 5)));

    update public.orders o
    set status = p_status,
        estimated_minutes = v_estimated_minutes,
        estimated_ready_at = now() + make_interval(mins => v_estimated_minutes),
        updated_by = auth.uid(),
        updated_at = now()
    where o.id = p_order_id;
  else
    update public.orders o
    set status = p_status,
        updated_by = auth.uid(),
        updated_at = now()
    where o.id = p_order_id;
  end if;

  insert into public.order_status_history (order_id, status, note, changed_by)
  values (p_order_id, p_status, coalesce(nullif(btrim(p_note), ''), 'Status changed'), auth.uid());

  return query
    select o.id, o.status, o.updated_at
    from public.orders o
    where o.id = p_order_id;
end;
$function$;

revoke all on function public.set_order_status(
  bigint, public.order_status, text, public.order_status
) from public, anon;
grant execute on function public.set_order_status(
  bigint, public.order_status, text, public.order_status
) to authenticated;


-- Estimated preparation time can only be changed for orders already Preparing.
-- Row locking prevents a concurrent Ready/Completed transition from racing this update.
create or replace function public.set_order_estimated_minutes(
  p_order_id bigint,
  p_minutes integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_current_status public.order_status;
begin
  if not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to update estimated preparation time' using errcode = '42501';
  end if;

  if p_minutes is null or p_minutes < 0 or p_minutes > 240 then
    raise exception 'Estimated preparation time must be between 0 and 240 minutes' using errcode = '22023';
  end if;

  select o.status
    into v_current_status
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_current_status <> 'preparing' then
    raise exception 'Preparation time can only be adjusted while an order is Preparing' using errcode = '22023';
  end if;

  update public.orders o
  set estimated_minutes = p_minutes,
      estimated_ready_at = now() + make_interval(mins => p_minutes),
      updated_by = auth.uid(),
      updated_at = now()
  where o.id = p_order_id;
end;
$function$;

revoke all on function public.set_order_estimated_minutes(bigint, integer) from public, anon;
grant execute on function public.set_order_estimated_minutes(bigint, integer) to authenticated;
