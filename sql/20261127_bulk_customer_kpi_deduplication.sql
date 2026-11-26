-- Prevent duplicate KPI aggregation when a customer has multiple activity rows.
do $$
declare v_definition text;
begin
 v_definition := pg_get_functiondef('public.get_admin_customers_with_bulk(integer,integer,text,timestamptz,timestamptz,text,text)'::regprocedure);
 v_definition := replace(v_definition, 'select customer_key from (', 'select distinct customer_key from (');
 execute v_definition;
end $$;
