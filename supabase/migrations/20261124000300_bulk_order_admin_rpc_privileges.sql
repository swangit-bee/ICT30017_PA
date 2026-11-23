revoke all on function public.admin_list_bulk_orders(text) from anon;
revoke all on function public.admin_review_bulk_order(text,text,text) from anon;
grant execute on function public.admin_list_bulk_orders(text) to authenticated;
grant execute on function public.admin_review_bulk_order(text,text,text) to authenticated;
create index if not exists idx_bulk_orders_reviewed_by on public.bulk_orders(reviewed_by);