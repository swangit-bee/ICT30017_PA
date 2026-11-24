# ToyyibPay sandbox payment workflow

- Deploy only the sandbox Edge Function in Smart M Coffee. Set TOYYIBPAY_SECRET_KEY and TOYYIBPAY_CATEGORY_CODE in Supabase secrets, never in Git.
- Guest checkout uses the private tracking token; callbacks use the gateway MD5 hash plus independent getBillTransactions verification. The browser return URL is never proof of payment.
- Apply the verified checkout migration before deploying the function. Verify JWT is disabled only for this function; it validates guest tokens and callback hashes itself.
- Optional CUSTOMER_BASE_URL restricts browser return origins. Without it, the sandbox uses the requesting browser origin (HTTPS or localhost).
- The former admin API payment routes intentionally return 410. Restart/redeploy old admin API instances to remove the legacy callback.
- A failed payment can retry the same bill. An ambiguous bill creation stays reserved and needs operator reconciliation; do not delete a reservation or issue a replacement until the gateway confirms no bill exists.
- No automatic cancellation, expiration reconciliation, or refunds are implemented. Do not use in production until those and payment tests are complete.
- Test with a fresh scheduled or ASAP order during valid ordering hours: unpaid orders absent in staff queue, successful sandbox callback produces one paid ledger row and one payment history event, failed/pending callbacks never queue unpaid orders, repeat callback does not downgrade paid status. Verify approved bulk orders only, and reject wrong tracking tokens.
- Keep the old sandbox key rotated because its prior value appeared in Git history. Do not rewrite shared history without team approval.
