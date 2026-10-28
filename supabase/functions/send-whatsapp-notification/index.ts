import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { phone, status, reference, reason } = await req.json();

    // Get secrets from Supabase Vault (Your leader will set these)
    const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
    const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
    const fromNumber = "whatsapp:+17372508034"; // Your Twilio Sandbox number
    
    // Ensure phone number has the whatsapp: prefix
    const toNumber = `whatsapp:${phone}`;

    let messageBody = "";

    if (status === "approved") {
      messageBody = `Hi! 🎉\n\nGood news! Your Bulk Order #${reference} has been APPROVED by M Coffee.\n\nTo proceed with your payment, please click the link below:\n👉 http://127.0.0.1:5503/bulk-status.html?ref=${reference}\n\nPlease complete the payment to confirm your order. Thank you!`;
    } else if (status === "rejected") {
      messageBody = `Hi,\n\nWe are sorry to inform you that your Bulk Order #${reference} has been REJECTED by M Coffee. 😔\n\nReason from Admin: "${reason}"\n\nIf you would like to change your pickup date, please contact us directly. Thank you.`;
    }

    // Twilio API call
    const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
    const formData = new URLSearchParams();
    formData.append("To", toNumber);
    formData.append("From", fromNumber);
    formData.append("Body", messageBody);

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Authorization": "Basic " + btoa(`${accountSid}:${authToken}`),
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: formData
    });

    const data = await response.json();

    return new Response(JSON.stringify(data), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});