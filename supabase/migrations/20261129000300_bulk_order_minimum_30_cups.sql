-- Client requirement: new bulk requests must contain at least 30 cups.
-- Preserve existing bulk orders and all other validation and permissions.
-- The historical table CHECK (>=20) is retained so legacy orders can still be updated.
DO $migration$
DECLARE
  definition text;
  old_rule constant text := $old$if v_cups<20 then raise exception 'Bulk orders require at least 20 cups'; end if;$old$;
  new_rule constant text := $new$if v_cups<30 then raise exception 'Bulk orders require at least 30 cups'; end if;$new$;
BEGIN
  SELECT pg_get_functiondef('public.submit_bulk_order(text,text,text,text,date,time without time zone)'::regprocedure) INTO definition;
  IF length(definition)-length(replace(definition,old_rule,'')) <> length(old_rule) THEN
    RAISE EXCEPTION 'Unexpected submit_bulk_order definition; review before applying';
  END IF;
  EXECUTE replace(definition,old_rule,new_rule);
END
$migration$;
