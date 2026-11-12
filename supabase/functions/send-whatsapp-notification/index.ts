// @ts-nocheck

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  // 1. Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    // 2. Get data from Admin frontend
    const { phone, status, reference, reason, customer_name } = await req.json();

    // 3. Get Twilio keys from Supabase Secrets
    const accountSid = Deno.env.get("AC73eca09aa46c0e18066e250ff67496b6"); // TWILIO_ACCOUNT_SID
    const apiKeySid = Deno.env.get("SK601e4801ff13d3084a0aa40b84ce3047"); // TWILIO_API_KEY_SID
    const apiKeySecret = Deno.env.get("zNwLuNjNUeXaNjx8Fg53N1v71juwDYhs"); // Twilio API Key Secret
    
    // Your Twilio Sandbox Number
    const fromNumber = "whatsapp:+17372508034"; 
    const toNumber = `whatsapp:${phone}`;

    // --- YOUR CONTENT SIDs FROM TWILIO CONSOLE ---
    const approvedTemplateSid = "HX33f494cc8e0c522c09f943a1ae189e28"; 
    const rejectedTemplateSid = "HXcda85626d8f66f0926ffa09b1d51b35a";

    let contentSid = "";
    let contentVariables = {};

    // 4. Build template based on status
    if (status === "approved") {
      contentSid = approvedTemplateSid;
      contentVariables = {
        "1": customer_name || "Customer", 
        "2": `http://127.0.0.1:5503/bulk-status.html?ref=${reference}`
      };
    } else if (status === "rejected") {
      contentSid = rejectedTemplateSid;
      contentVariables = {
        "1": customer_name || "Customer",
        "2": reference,
        "3": reason || "No reason provided"
      };
    }

    // 5. Send request to Twilio API
    const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
    
    const formData = new URLSearchParams();
    formData.append("To", toNumber);
    formData.append("From", fromNumber);
    formData.append("ContentSid", contentSid);
    formData.append("ContentVariables", JSON.stringify(contentVariables));

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Authorization": "Basic " + btoa(`${apiKeySid}:${apiKeySecret}`),
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: formData
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Failed to send WhatsApp message");
    }

    return new Response(JSON.stringify({ success: true, data }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });

  } catch (error) {
    // Fix for the 'unknown' error type
    const errorMessage = error instanceof Error ? error.message : String(error);
    
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});