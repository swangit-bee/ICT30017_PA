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
    // 2. Get order details from frontend
    const { order_number, customer_name, customer_email, customer_phone, amount } = await req.json();

    // 3. Get ToyyibPay keys from Supabase Secrets (Uses the NAME, not the actual key)
    const secretKey = Deno.env.get("mf9jqijx-3obl-d75d-er1c-53f0cjp9kr9u"); // TOYYIBPAY_SECRET_KEY
    const categoryCode = Deno.env.get("e6z005wn"); // TOYYIBPAY_CATEGORY_CODE
    
    // IMPORTANT: Using Sandbox URL. Change to 'https://toyyibpay.com/...' for LIVE.
    const apiUrl = "https://dev.toyyibpay.com/index.php/api/createBill";

    // ToyyibPay requires amount in cents (e.g., RM 10.00 -> 1000)
    const amountInCents = Math.round(amount * 100);

    // 4. Prepare data for ToyyibPay
    const formData = new URLSearchParams();
    formData.append("userSecretKey", secretKey || "");
    formData.append("categoryCode", categoryCode || "");
    formData.append("billName", "M Coffee Order " + order_number);
    formData.append("billDescription", "Payment for bulk order " + order_number);
    formData.append("billPriceSetting", "1");
    formData.append("billPayorInfo", "1");
    formData.append("billAmount", amountInCents.toString());
    
    // Where the user goes after payment
    formData.append("billReturnUrl", "http://127.0.0.1:5503/tracking.html"); 
    
    // ToyyibPay Callback URL (optional for demo)
    formData.append("billCallbackUrl", ""); 
    
    formData.append("billTo", customer_name);
    formData.append("billEmail", customer_email);
    formData.append("billPhone", customer_phone);

    // 5. Send request to ToyyibPay API
    const response = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData
    });

    const data = await response.json();

    // 6. Return the payment URL to the frontend
    if (data && data[0] && data[0].BillCode) {
      const paymentUrl = `https://dev.toyyibpay.com/${data[0].BillCode}`;
      
      return new Response(JSON.stringify({ payment_url: paymentUrl }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    } else {
      throw new Error("Failed to get BillCode from ToyyibPay. Check API keys.");
    }

  } catch (error) {
    // Fix for the 'unknown' error type
    const errorMessage = error instanceof Error ? error.message : String(error);
    
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});