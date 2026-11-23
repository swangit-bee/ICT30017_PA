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

    // 3. USING YOUR ACTUAL KEYS FROM THE SCREENSHOT
    const secretKey = "hp6owf2q-rn4e-603s-foq6-ztrsomrkqk5e"; 
    const categoryCode = "qz0sbugr";
    
    // IMPORTANT: Sandbox URL
    const apiUrl = "https://dev.toyyibpay.com/index.php/api/createBill";

    // ToyyibPay requires amount in cents (e.g., RM 10.00 -> 1000)
    const amountInCents = Math.round(amount * 100);

    // Ensure phone is just numbers (remove +, spaces, or dashes)
    let cleanPhone = String(customer_phone).replace(/\D/g, ''); 
    if (cleanPhone.startsWith('60')) {
      cleanPhone = '0' + cleanPhone.substring(2); // Convert 60123 to 0123
    }

    // 4. Prepare data for ToyyibPay
    const formData = new URLSearchParams();
    formData.append("userSecretKey", secretKey);
    formData.append("categoryCode", categoryCode);
    formData.append("billName", "M Coffee Order " + order_number);
    formData.append("billDescription", "Payment for order " + order_number);
    formData.append("billPriceSetting", "1");
    formData.append("billPayorInfo", "1");
    formData.append("billAmount", amountInCents.toString());
    
    // Where the user goes after payment
    formData.append("billReturnUrl", "http://127.0.0.1:5503/tracking.html"); 
    formData.append("billCallbackUrl", ""); 
    
    formData.append("billTo", customer_name);
    formData.append("billEmail", customer_email);
    formData.append("billPhone", cleanPhone); 

    // 5. Send request to ToyyibPay API
    const response = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData
    });

    const data = await response.json();
    
    // Log to Supabase Logs just in case
    console.log("ToyyibPay API Response:", JSON.stringify(data));

    // 6. Return the payment URL to the frontend
    if (data && data[0] && data[0].BillCode) {
      const paymentUrl = `https://dev.toyyibpay.com/${data[0].BillCode}`;
      
      return new Response(JSON.stringify({ payment_url: paymentUrl }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    } else {
      throw new Error(data[0]?.msg || "Failed to get BillCode. Check keys.");
    }

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});