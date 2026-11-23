-- Private notification audit log with retry support for bulk-order WhatsApp.
create table if not exists public.bulk_whatsapp_notifications (
  id uuid primary key default gen_random_uuid(),
  request_number text not null references public.bulk_orders(request_number) on delete cascade,
  notification_type text not null check (notification_type in ('bulk_approved','bulk_rejected')),
  recipient_phone text not null,
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  provider_sid text,
  error_message text,
  attempt_count integer not null default 1 check (attempt_count > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists idx_bulk_whatsapp_notifications_request
  on public.bulk_whatsapp_notifications(request_number, created_at desc);
alter table public.bulk_whatsapp_notifications enable row level security;
revoke all on public.bulk_whatsapp_notifications from public, anon, authenticated;
grant select, insert, update on public.bulk_whatsapp_notifications to service_role;

create or replace function public.admin_list_bulk_orders(p_status text default 'pending_approval')
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_result jsonb;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select coalesce(jsonb_agg(row_data order by created_at desc), '[]'::jsonb)
  into v_result
  from (
    select b.id,b.request_number,b.customer_name,b.customer_email,b.customer_phone,
      b.pickup_date,b.pickup_time,b.estimated_total,b.total_cups,b.status,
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
$$;
revoke all on function public.admin_list_bulk_orders(text) from public, anon;
grant execute on function public.admin_list_bulk_orders(text) to authenticated;
