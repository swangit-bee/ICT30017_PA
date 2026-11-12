// @ts-nocheck

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { order_number, customer_name, customer_email, customer_phone, amount } = await req.json();

    const secretKey = Deno.env.get("TOYYIBPAY_SECRET_KEY"); 
    const categoryCode = Deno.env.get("TOYYIBPAY_CATEGORY_CODE");
    
    const apiUrl = "https://dev.toyyibpay.com/index.php/api/createBill";
    const amountInCents = Math.round(amount * 100);

    // Ensure phone is just numbers (remove +, spaces, or dashes)
    let cleanPhone = String(customer_phone).replace(/\D/g, ''); 
    if (cleanPhone.startsWith('60')) {
      cleanPhone = '0' + cleanPhone.substring(2); // Convert 60123 to 0123
    }

    const formData = new URLSearchParams();
    formData.append("userSecretKey", secretKey || "");
    formData.append("categoryCode", categoryCode || "");
    formData.append("billName", "M Coffee Order " + order_number);
    formData.append("billDescription", "Payment for order " + order_number);
    formData.append("billPriceSetting", "1");
    formData.append("billPayorInfo", "1");
    formData.append("billAmount", amountInCents.toString());
    formData.append("billReturnUrl", "http://127.0.0.1:5503/tracking.html"); 
    formData.append("billCallbackUrl", ""); 
    
    formData.append("billTo", customer_name);
    formData.append("billEmail", customer_email);
    formData.append("billPhone", cleanPhone); 

    const response = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData
    });

    const data = await response.json();
    
    // LOG THE EXACT TOYYIBPAY RESPONSE SO YOU CAN SEE IT IN SUPABASE LOGS
    console.log("ToyyibPay API Response:", JSON.stringify(data));

    if (data && data[0] && data[0].BillCode) {
      const paymentUrl = `https://dev.toyyibpay.com/${data[0].BillCode}`;
      
      return new Response(JSON.stringify({ payment_url: paymentUrl }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    } else {
      throw new Error(data[0]?.msg || "Failed to get BillCode from ToyyibPay");
    }

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});