create or replace function public.set_order_status(
  p_order_id bigint,
  p_status public.order_status,
  p_note text default null,
  p_expected_current_status public.order_status default null
)
returns table(id bigint, status public.order_status, updated_at timestamptz)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_previous public.order_status;
  v_payment_status text;
  v_is_admin boolean := public.is_order_admin();
  v_staff_allowed boolean;
begin
  select exists(
    select 1 from public.employees e
    where (e.auth_id = auth.uid()
      or lower(coalesce(e.email, '')) = lower(coalesce(auth.jwt()->>'email', ''))
      or e.id::text = auth.uid()::text)
      and lower(coalesce(e.role, '')) = 'staff'
      and lower(coalesce(e.status, 'active')) in ('active', 'approved')
  ) into v_staff_allowed;

  if not (v_is_admin or v_staff_allowed) then
    raise exception 'Not authorized to update orders' using errcode = '42501';
  end if;

  if p_expected_current_status is null then
    raise exception 'Refresh this order and retry: expected current status is required' using errcode = '22023';
  end if;

  if p_status = 'cancelled' then
    if not v_is_admin then
      raise exception 'Only Owner/Admin can cancel orders' using errcode = '42501';
    end if;
    if nullif(btrim(p_note), '') is null then
      raise exception 'A cancellation reason is required' using errcode = '22023';
    end if;
  end if;

  select o.status, o.payment_status
    into v_previous, v_payment_status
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

  if v_payment_status <> 'paid' then
    raise exception 'This order is not paid. It cannot enter the kitchen workflow.' using errcode = '23514';
  end if;

  if not (
    (v_previous = 'queued' and p_status = 'preparing')
    or (v_previous = 'preparing' and p_status = 'ready')
    or (v_previous = 'ready' and p_status = 'completed')
    or (v_is_admin and v_previous in ('queued', 'preparing', 'ready') and p_status = 'cancelled')
  ) then
    raise exception 'Invalid order status transition: % to %', v_previous, p_status using errcode = '22023';
  end if;

  -- Start the normal-order preparation countdown in the same transaction
  -- as Queued -> Preparing. Scheduled/bulk workflows are intentionally unchanged.
  update public.orders o
  set status = p_status,
      estimated_ready_at = case
        when v_previous = 'queued' and p_status = 'preparing'
          then now() + make_interval(mins => coalesce(o.estimated_minutes, 5))
        else o.estimated_ready_at
      end,
      updated_by = auth.uid(),
      updated_at = now()
  where o.id = p_order_id;

  insert into public.order_status_history(order_id, status, note, changed_by)
  values (
    p_order_id,
    p_status,
    coalesce(nullif(btrim(p_note), ''), 'Status changed'),
    auth.uid()
  );

  return query
    select o.id, o.status, o.updated_at
    from public.orders o
    where o.id = p_order_id;
end;
$function$;
