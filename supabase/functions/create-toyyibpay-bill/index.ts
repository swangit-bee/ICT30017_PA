import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { order_number, customer_name, customer_email, customer_phone, amount } = await req.json();

    const secretKey = Deno.env.get("TOYYIBPAY_SECRET_KEY");
    const categoryCode = Deno.env.get("TOYYIBPAY_CATEGORY_CODE");
    
    // IMPORTANT: Change this to 'https://toyyibpay.com/' when going Live
    const apiUrl = "https://dev.toyyibpay.com/index.php/api/createBill";

    // ToyyibPay requires amount in cents (RM 10.00 -> 1000)
    const amountInCents = Math.round(amount * 100);

    const formData = new URLSearchParams();
    formData.append("userSecretKey", secretKey);
    formData.append("categoryCode", categoryCode);
    formData.append("billName", "M Coffee Order " + order_number);
    formData.append("billDescription", "Payment for order " + order_number);
    formData.append("billPriceSetting", "1");
    formData.append("billPayorInfo", "1");
    formData.append("billAmount", amountInCents.toString());
    formData.append("billReturnUrl", "http://127.0.0.1:5503/tracking.html");
    formData.append("billCallbackUrl", "YOUR_SUPABASE_URL/functions/v1/toyyibpay-callback");
    formData.append("billTo", customer_name);
    formData.append("billEmail", customer_email);
    formData.append("billPhone", customer_phone);

    const response = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData
    });

    const data = await response.json();

    // ToyyibPay returns an array with a BillCode
    if (data && data[0] && data[0].BillCode) {
      const paymentUrl = `https://dev.toyyibpay.com/${data[0].BillCode}`;
      
      return new Response(JSON.stringify({ payment_url: paymentUrl }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    } else {
      throw new Error("Failed to get BillCode from ToyyibPay");
    }

  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});