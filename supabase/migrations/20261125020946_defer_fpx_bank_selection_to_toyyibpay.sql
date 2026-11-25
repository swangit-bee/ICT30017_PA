-- ToyyibPay collects the bank on its hosted checkout; keep all other validation intact.
DO $migration$
DECLARE
  definition text;
  bank_check constant text := $check$ if lower(p_payment_method)='fpx' and nullif(btrim(p_payment_details->>'bank'),'') is null then raise exception 'Choose a bank for FPX payment'; end if;
$check$;
BEGIN
  SELECT pg_get_functiondef('public.create_customer_order(text,text,text,text,timestamptz,text,jsonb,jsonb)'::regprocedure) INTO definition;
  IF (length(definition)-length(replace(definition,bank_check,''))) <> length(bank_check) THEN
    RAISE EXCEPTION 'Unexpected create_customer_order definition; review before applying';
  END IF;
  EXECUTE replace(definition,bank_check,'');
END
$migration$;
-- Verify the FPX request reaches item validation without a bank; no orders are created.
DO $verify$
BEGIN
  BEGIN
    PERFORM public.create_customer_order('Checkout validation test','test@example.invalid','0123456789','asap',NULL,'fpx','{"provider":"ToyyibPay","status":"pending"}'::jsonb,'[]'::jsonb);
    RAISE EXCEPTION 'Unexpected order creation';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'At least one cart item is required' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.create_customer_order('Checkout validation test','test@example.invalid','0123456789','asap',NULL,'ewallet','{}'::jsonb,'[]'::jsonb);
    RAISE EXCEPTION 'Unexpected e-wallet validation result';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'Choose an e-wallet' THEN RAISE; END IF;
  END;
END
$verify$;
