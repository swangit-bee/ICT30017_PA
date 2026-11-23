// Deprecated legacy endpoint.
// Bulk WhatsApp notifications are sent by the authenticated Admin API route.
// This function intentionally sends no messages and is retained only to close
// the previously unauthenticated, mismatched endpoint safely.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: corsHeaders });
  return new Response(JSON.stringify({
    ok: false,
    deprecated: true,
    error: 'This legacy endpoint is disabled. Use the authenticated Admin API bulk notification route.'
  }), {
    status: 410,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });
});
