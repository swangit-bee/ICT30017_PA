-- Roll back the checklist-completion requirement added by
-- 20261126000200_bulk_checklist_ready_guard.
-- Restore the existing bulk preparation status workflow without changing
-- its approved + verified-payment eligibility or staff authorization.

create or replace function public.set_staff_bulk_order_status(p_request_number text, p_expected_status text, p_status text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_id uuid; v_current text; v_changed timestamptz;
begin
  if auth.uid() is null or not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to manage bulk orders' using errcode='42501';
  end if;
  select b.id into v_id from public.bulk_orders b where b.request_number=p_request_number for update;
  if not found or not public.bulk_preparation_eligible(v_id) then
    raise exception 'Bulk order must be approved and have a verified successful payment';
  end if;
  v_current:=public.bulk_preparation_current(v_id);
  if p_expected_status is distinct from v_current then
    raise exception 'Bulk order status changed. Refresh and retry.' using errcode='40001';
  end if;
  if p_status is null or not ((v_current='scheduled' and p_status='preparing')
    or (v_current='preparing' and p_status='ready')
    or (v_current='ready' and p_status='completed')) then
    raise exception 'Invalid bulk preparation status transition' using errcode='22023';
  end if;
  insert into public.bulk_order_preparation_history(bulk_order_id,preparation_status,changed_by)
  values(v_id,p_status,auth.uid()) returning changed_at into v_changed;
  return jsonb_build_object('request_number',p_request_number,'preparation_status',p_status,'changed_at',v_changed);
end;
$function$;
