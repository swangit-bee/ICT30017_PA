-- Separate WhatsApp delivery ledger for bulk orders.
-- Keeps bulk notification history independent from normal orders and avoids
-- assuming bulk UUIDs can be stored in the normal orders bigint foreign key.
create table if not exists public.bulk_order_whatsapp_notification_logs (
  id uuid primary key default gen_random_uuid(),
  bulk_order_id uuid not null references public.bulk_orders(id) on delete cascade,
  notification_type text not null check (notification_type in ('payment_success','bulk_order_ready')),
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  twilio_sid text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (bulk_order_id, notification_type)
);

alter table public.bulk_order_whatsapp_notification_logs enable row level security;
revoke all on public.bulk_order_whatsapp_notification_logs from public, anon, authenticated;
grant select, insert, update, delete on public.bulk_order_whatsapp_notification_logs to service_role;
