create or replace function public.set_scheduled_order_preparing(
  p_order_id bigint,
  p_expected_current_status public.order_status,
  p_allow_early_override boolean default false
)
returns table(id bigint, status public.order_status, updated_at timestamptz)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_pickup timestamptz;
  v_status public.order_status;
  v_paid text;
  v_now timestamptz := clock_timestamp();
  v_early_minutes integer;
begin
  if auth.uid() is null or not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to prepare scheduled orders' using errcode = '42501';
  end if;

  select o.pickup_time, o.status, o.payment_status
    into v_pickup, v_status, v_paid
  from public.orders o
  where o.id = p_order_id
    and (lower(coalesce(o.pickup_mode, '')) = 'schedule' or o.pickup_time is not null)
  for update;

  if not found then
    raise exception 'Scheduled order not found';
  end if;
  if v_status is distinct from p_expected_current_status then
    raise exception 'Order status changed. Refresh and retry.' using errcode = '40001';
  end if;
  if v_status <> 'queued' then
    raise exception 'Only queued scheduled orders can start preparation';
  end if;
  if v_paid <> 'paid' then
    raise exception 'This order is not paid';
  end if;
  if v_pickup is null then
    raise exception 'Scheduled pickup time is missing';
  end if;

  if v_now < v_pickup - interval '30 minutes' then
    if not coalesce(p_allow_early_override, false) then
      raise exception 'Preparation opens 30 minutes before pickup. Confirm an early-start override to continue.' using errcode = '22023';
    end if;
    v_early_minutes := greatest(
      1,
      ceil(extract(epoch from ((v_pickup - interval '30 minutes') - v_now)) / 60)::integer
    );
  else
    v_early_minutes := 0;
  end if;

  perform set_config(
    'app.staff_scheduled_override',
    case when v_early_minutes > 0 then 'on' else 'off' end,
    true
  );

  -- Preserve the existing guarded status transition and audit history.
  perform public.set_order_status(
    p_order_id,
    'preparing',
    case
      when v_early_minutes > 0
        then 'Early preparation override confirmed (' || v_early_minutes || ' minutes early)'
      else 'Scheduled preparation window opened'
    end,
    p_expected_current_status
  );

  -- Start the preparation timer in the same transaction as Queued -> Preparing.
  -- Use the same estimated_minutes value/default as ASAP orders.
  update public.orders o
  set estimated_ready_at = clock_timestamp() + make_interval(mins => coalesce(o.estimated_minutes, 5)),
      updated_by = auth.uid(),
      updated_at = clock_timestamp()
  where o.id = p_order_id
    and o.status = 'preparing';

  if v_early_minutes > 0 then
    insert into public.scheduled_order_start_overrides(
      order_id,
      staff_id,
      pickup_time,
      started_at,
      minutes_early
    )
    values (
      p_order_id,
      auth.uid(),
      v_pickup,
      v_now,
      v_early_minutes
    );
  end if;

  return query
    select o.id, o.status, o.updated_at
    from public.orders o
    where o.id = p_order_id;
end;
$function$;
