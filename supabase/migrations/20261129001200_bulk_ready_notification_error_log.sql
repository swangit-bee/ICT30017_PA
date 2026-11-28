alter table public.bulk_order_whatsapp_notification_logs
  add column if not exists error_message text;
