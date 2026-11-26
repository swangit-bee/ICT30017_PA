-- Future-only Bulk Order item cost capture; historical records are never backfilled.
create table if not exists public.bulk_order_item_cost_components (
 id uuid primary key default gen_random_uuid(),
 bulk_order_item_id uuid not null references public.bulk_order_items(id) on delete cascade,
 component_key text not null, component_name text not null, cost_price numeric(12,2),
 captured_at timestamptz not null default now(), unique(bulk_order_item_id,component_key)
);
create index if not exists idx_bulk_item_cost_components_item on public.bulk_order_item_cost_components(bulk_order_item_id);
alter table public.bulk_order_item_cost_components enable row level security;
drop policy if exists "Admins can read bulk item cost snapshots" on public.bulk_order_item_cost_components;
create policy "Admins can read bulk item cost snapshots" on public.bulk_order_item_cost_components for select to authenticated using(public.is_admin());

create or replace function public.finance_capture_bulk_item_costs()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_menu_id text; v_cost numeric(12,2); v_matches integer; v_option text; v_idx integer:=0; v_addon jsonb;
begin
 select count(*),min(m.id) into v_matches,v_menu_id from public.menu m where lower(btrim(m.name))=lower(btrim(new.menu_item_name));
 v_cost:=null; if v_matches=1 then select mc.cost_price into v_cost from public.menu_costs mc where mc.menu_item_id=v_menu_id; end if;
 insert into public.bulk_order_item_cost_components(bulk_order_item_id,component_key,component_name,cost_price)
 values(new.id,'base',new.menu_item_name,case when v_matches=1 then v_cost else null end) on conflict do nothing;
 v_option:=nullif(btrim(coalesce(new.options->>'milk','')),'');
 if v_option is not null and lower(v_option)<>'fresh milk' then
  select count(*),min(m.id) into v_matches,v_menu_id from public.menu m where lower(btrim(m.name))=lower(v_option) and lower(coalesce(m.category,''))='add on';
  v_cost:=null; if v_matches=1 then select mc.cost_price into v_cost from public.menu_costs mc where mc.menu_item_id=v_menu_id; end if;
  insert into public.bulk_order_item_cost_components(bulk_order_item_id,component_key,component_name,cost_price)
  values(new.id,'milk',v_option,case when v_matches=1 then v_cost else null end) on conflict do nothing;
 end if;
 if jsonb_typeof(new.options->'addons')='array' then
  for v_addon in select value from jsonb_array_elements(new.options->'addons') loop
   v_option:=nullif(btrim(v_addon #>> '{}'),'');
   if v_option is not null and lower(v_option)<>'fresh milk' then
    v_idx:=v_idx+1;
    select count(*),min(m.id) into v_matches,v_menu_id from public.menu m where lower(btrim(m.name))=lower(v_option) and lower(coalesce(m.category,''))='add on';
    v_cost:=null; if v_matches=1 then select mc.cost_price into v_cost from public.menu_costs mc where mc.menu_item_id=v_menu_id; end if;
    insert into public.bulk_order_item_cost_components(bulk_order_item_id,component_key,component_name,cost_price)
    values(new.id,'addon:'||v_idx::text,v_option,case when v_matches=1 then v_cost else null end) on conflict do nothing;
   end if;
  end loop;
 end if;
 return new;
end $$;
drop trigger if exists trg_finance_capture_bulk_item_costs on public.bulk_order_items;
create trigger trg_finance_capture_bulk_item_costs after insert on public.bulk_order_items for each row execute function public.finance_capture_bulk_item_costs();
revoke all on function public.finance_capture_bulk_item_costs() from public,anon,authenticated;

create or replace function public.finance_get_report_with_bulk(p_start date,p_end date)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare b jsonb; rev numeric(12,2):=0; bcogs numeric(12,2):=0; bexpected bigint:=0; bcosted bigint:=0;
 n_expected bigint:=0; n_costed bigint:=0; revenue numeric(12,2):=0; cogs numeric(12,2):=0; expenses numeric(12,2):=0; missing bigint:=0;
begin
 perform public.finance_assert_admin();
 if p_start is null or p_end is null or p_start>p_end then raise exception 'A valid start and end date are required'; end if;
 b:=public.finance_get_report(p_start,p_end);
 select coalesce(sum(bo.estimated_total),0)::numeric(12,2) into rev from public.bulk_orders bo
 where public.bulk_preparation_eligible(bo.id) and bo.paid_at >= (p_start::timestamp at time zone 'Asia/Kuching') and bo.paid_at < ((p_end+1)::timestamp at time zone 'Asia/Kuching');
 with eligible as (
  select i.id,i.quantity,i.options from public.bulk_orders o join public.bulk_order_items i on i.bulk_order_id=o.id
  where public.bulk_preparation_eligible(o.id) and o.paid_at >= (p_start::timestamp at time zone 'Asia/Kuching') and o.paid_at < ((p_end+1)::timestamp at time zone 'Asia/Kuching')
 ), expected as (
  select e.id,e.quantity,1
   + case when nullif(btrim(coalesce(e.options->>'milk','')),'') is not null and lower(btrim(e.options->>'milk'))<>'fresh milk' then 1 else 0 end
   + case when jsonb_typeof(e.options->'addons')='array' then (select count(*)::int from jsonb_array_elements_text(e.options->'addons') a(value) where lower(btrim(a.value))<>'fresh milk') else 0 end as cnt
  from eligible e
 ), costs as (
  select e.id,e.quantity,e.cnt,count(c.id)::bigint snap,count(c.id) filter(where c.cost_price is not null)::bigint costed,coalesce(sum(c.cost_price),0)::numeric unit_cost
  from expected e left join public.bulk_order_item_cost_components c on c.bulk_order_item_id=e.id group by e.id,e.quantity,e.cnt
 )
 select coalesce(sum(cnt*quantity),0),coalesce(sum(costed*quantity),0),coalesce(sum(unit_cost*quantity),0)
 into bexpected,bcosted,bcogs from costs;
 n_expected:=coalesce((b->>'item_count')::bigint,0); n_costed:=coalesce((b->>'costed_item_count')::bigint,0);
 missing:=greatest(n_expected-n_costed,0)+greatest(bexpected-bcosted,0);
 revenue:=coalesce((b->>'completed_order_value')::numeric,0)+rev; cogs:=coalesce((b->>'cogs')::numeric,0)+bcogs; expenses:=coalesce((b->>'operating_expenses')::numeric,0);
 return b||jsonb_build_object(
  'completed_order_value',round(revenue,2),'normal_order_value',coalesce((b->>'completed_order_value')::numeric,0),'bulk_order_value',round(rev,2),
  'bulk_cogs',round(bcogs,2),'bulk_item_count',bexpected,'bulk_costed_item_count',bcosted,'bulk_missing_cost_count',greatest(bexpected-bcosted,0),
  'cogs',round(cogs,2),'gross_profit',case when missing=0 then round(revenue-cogs,2) else null end,
  'net_profit',case when missing=0 then round(revenue-cogs-expenses,2) else null end,
  'margin_percent',case when revenue>0 and missing=0 then round(((revenue-cogs-expenses)/revenue)*100,2) else null end,
  'item_count',n_expected+bexpected,'costed_item_count',n_costed+bcosted,'missing_cost_count',missing,
  'cost_coverage_percent',case when n_expected+bexpected=0 then 100 else round(((n_costed+bcosted)::numeric/(n_expected+bexpected))*100,2) end);
end $$;
grant execute on function public.finance_get_report_with_bulk(date,date) to authenticated;

create or replace function public.get_dashboard_hourly_revenue_split(p_start_date timestamptz,p_end_date timestamptz)
returns table(hour integer,label text,normal_revenue numeric,normal_orders integer,bulk_revenue numeric,bulk_orders integer)
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if not public.is_admin() then raise exception 'Only active administrators can view revenue analytics' using errcode='42501'; end if;
 if p_start_date is null or p_end_date is null or p_end_date<=p_start_date then raise exception 'A valid reporting period is required'; end if;
 return query
 with hours as(select generate_series(0,23)::int h),
 n as(select extract(hour from(o.created_at at time zone 'Asia/Kuching'))::int h,sum(o.subtotal)::numeric(12,2) revenue,count(*)::int orders from public.orders o where o.status='completed' and lower(coalesce(o.payment_status,''))='paid' and o.created_at>=p_start_date and o.created_at<p_end_date group by 1),
 b as(select extract(hour from(o.paid_at at time zone 'Asia/Kuching'))::int h,sum(o.estimated_total)::numeric(12,2) revenue,count(*)::int orders from public.bulk_orders o where public.bulk_preparation_eligible(o.id) and o.paid_at>=p_start_date and o.paid_at<p_end_date group by 1)
 select h.h,to_char(make_time(h.h,0,0),'FMHH12 AM'),coalesce(n.revenue,0)::numeric,coalesce(n.orders,0)::int,coalesce(b.revenue,0)::numeric,coalesce(b.orders,0)::int from hours h left join n on n.h=h.h left join b on b.h=h.h order by h.h;
end $$;
grant execute on function public.get_dashboard_hourly_revenue_split(timestamptz,timestamptz) to authenticated;
notify pgrst,'reload schema';
