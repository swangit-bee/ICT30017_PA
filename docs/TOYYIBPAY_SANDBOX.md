# ToyyibPay sandbox payment workflow

- Deploy only the sandbox Edge Function in Smart M Coffee. Set TOYYIBPAY_SECRET_KEY and TOYYIBPAY_CATEGORY_CODE in Supabase secrets, never in Git.
- Guest checkout uses the private tracking token; callbacks use the gateway MD5 hash plus independent getBillTransactions verification. The browser return URL is never proof of payment.
- Apply the verified checkout migration before deploying the function. Verify JWT is disabled only for this function; it validates guest tokens and callback hashes itself.
- `CUSTOMER_BASE_URL` is the canonical public customer-site base URL used for outbound WhatsApp tracking links. Set it to the active public HTTPS site root (for example the Vercel production domain after launch).
- `CUSTOMER_ALLOWED_ORIGINS` is an optional comma-separated allow-list of exact browser origins allowed for ToyyibPay return pages. It may include local development origins, the ngrok HTTPS origin, the Vercel Preview origin, and the Vercel production origin. Include scheme and port where applicable; do not use wildcards or paths.
- When neither URL setting is configured, local development continues to use the browser request origin. Once `CUSTOMER_BASE_URL` is set, additional testing hosts must be listed in `CUSTOMER_ALLOWED_ORIGINS`.
- The browser builds its payment return URL from the page's current origin, so no ngrok or Vercel hostname is hard-coded in customer JavaScript. The ToyyibPay callback remains on the Supabase Edge Function URL and does not move when the website host changes.
- Paid bulk-order WhatsApp notifications include a `bulk-status.html` tracking link when a public HTTPS `CUSTOMER_BASE_URL` is configured.
- The former admin API payment routes intentionally return 410. Restart/redeploy old admin API instances to remove the legacy callback.
- A failed payment can retry the same bill. An ambiguous bill creation stays reserved and needs operator reconciliation; do not delete a reservation or issue a replacement until the gateway confirms no bill exists.
- No automatic cancellation, expiration reconciliation, or refunds are implemented. Do not use in production until those and payment tests are complete.
- Test with a fresh scheduled or ASAP order during valid ordering hours: unpaid orders absent in staff queue, successful sandbox callback produces one paid ledger row and one payment history event, failed/pending callbacks never queue unpaid orders, repeat callback does not downgrade paid status. Verify approved bulk orders only, and reject wrong tracking tokens.
- Keep the old sandbox key rotated because its prior value appeared in Git history. Do not rewrite shared history without team approval.
