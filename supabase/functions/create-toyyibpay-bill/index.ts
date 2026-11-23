// Explicit demo-only ToyyibPay endpoint.
// No bill is created, no payment is collected, and no successful result is returned.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: corsHeaders });
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, demo: true, error: 'Method not allowed' }), {
      status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
  return new Response(JSON.stringify({
    ok: false,
    demo: true,
    payment_enabled: false,
    payment_status: 'unpaid',
    message: 'ToyyibPay is disabled in this demo. No bill was created and no payment was collected.'
  }), {
    status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });
});
