// Temporary ToyyibPay demo bypass.
// This intentionally does not create a real bill or collect payment.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const requestNumber = String(body?.order_number || body?.request_number || '').trim();

    console.log('ToyyibPay demo bypass requested for:', requestNumber || '(no order reference)');

    // Preserve the previous successful-looking demo response and return the
    // customer to the bulk-order status page. This is not a payment confirmation.
    return new Response(JSON.stringify({
      ok: true,
      demo: true,
      payment_url: '/bulk-status.html',
      request_number: requestNumber || null,
      message: 'ToyyibPay is temporarily bypassed for demo testing.',
    }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('ToyyibPay demo bypass error:', message);
    return new Response(JSON.stringify({ ok: false, error: message }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
