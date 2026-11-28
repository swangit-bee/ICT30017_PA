-- Shared normal-order WhatsApp delivery ledger.
-- Supports the existing staff-triggered order_ready event and the verified
-- payment callback's order_placed event. Service-role only.

create table if not exists public.whatsapp_notification_logs (
  id uuid primary key default gen_random_uuid(),
  order_id bigint not null references public.orders(id) on delete cascade,
  notification_type text not null,
  status text not null default 'pending',
  twilio_sid text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.whatsapp_notification_logs
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists order_id bigint,
  add column if not exists notification_type text,
  add column if not exists status text default 'pending',
  add column if not exists twilio_sid text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists sent_at timestamptz;

do $migration$
declare
  v_constraint record;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.whatsapp_notification_logs'::regclass
      and contype = 'c'
      and (
        pg_get_constraintdef(oid) ilike '%notification_type%'
        or pg_get_constraintdef(oid) ilike '%status%'
      )
  loop
    execute format('alter table public.whatsapp_notification_logs drop constraint %I', v_constraint.conname);
  end loop;
end
$migration$;

alter table public.whatsapp_notification_logs
  add constraint whatsapp_notification_logs_type_check
    check (notification_type in ('order_placed','order_ready')),
  add constraint whatsapp_notification_logs_status_check
    check (status in ('pending','sent','failed'));

create unique index if not exists whatsapp_notification_logs_order_type_uidx
  on public.whatsapp_notification_logs(order_id, notification_type);

alter table public.whatsapp_notification_logs enable row level security;
revoke all on public.whatsapp_notification_logs from public, anon, authenticated;
grant select, insert, update, delete on public.whatsapp_notification_logs to service_role;
