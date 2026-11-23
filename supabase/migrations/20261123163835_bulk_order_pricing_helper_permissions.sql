-- Keep the pricing helper internal; customer-facing RPCs call it as their owner.
revoke all on function public.bulk_menu_unit_price(text, text, text, jsonb) from public, anon, authenticated;
