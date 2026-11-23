// @ts-nocheck

// 1. Define CORS headers at the top of the file
const corsHeaders = {
  'Access-Control-Allow-Origin': '*', // Allow requests from any domain
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS', // Explicitly allow POST and OPTIONS
}

Deno.serve(async (req) => {
  // 2. Handle CORS preflight request
  if (req.method === 'OPTIONS') {
    return new Response('ok', { 
      headers: corsHeaders,
      status: 200 // Explicitly return 200 OK
    })
  }

  try {
    const { order_number, customer_name, customer_email, customer_phone, amount } = await req.json();

    const secretKey = "hp6owf2q-rn4e-603s-foq6-ztrsomrkqk5e"; 
    const categoryCode = "qz0sbugr";
    const apiUrl = "https://dev.toyyibpay.com/index.php/api/createBill";

    const amountInCents = Math.round(amount * 100);
    if (amountInCents < 100) throw new Error("Amount must be at least RM 1.00");

    let cleanPhone = String(customer_phone).replace(/\D/g, ''); 
    if (cleanPhone.startsWith('60')) {
      cleanPhone = '0' + cleanPhone.substring(2);
    }

    const formData = new URLSearchParams();
    formData.append("userSecretKey", secretKey);
    formData.append("categoryCode", categoryCode);
    formData.append("billName", order_number.substring(0, 30)); 
    formData.append("billDescription", "Payment for bulk order " + order_number);
    formData.append("billPriceSetting", "1");
    formData.append("billPayorInfo", "1");
    formData.append("billAmount", amountInCents.toString());
    formData.append("billReturnUrl", `http://127.0.0.1:5503/bulk-status.html?ref=${order_number}`); 
    formData.append("billCallbackUrl", ""); 
    formData.append("billTo", customer_name);
    formData.append("billEmail", customer_email);
    formData.append("billPhone", cleanPhone); 

    const response = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData
    });

    const responseText = await response.text();
    let data;
    
    try {
      data = JSON.parse(responseText);
    } catch (e) {
      console.error("ToyyibPay Error (Not JSON):", responseText);
      throw new Error(`ToyyibPay Error: ${responseText}`);
    }

    console.log("ToyyibPay API Response:", JSON.stringify(data));

    if (data && data[0] && data[0].BillCode) {
      const paymentUrl = `https://dev.toyyibpay.com/${data[0].BillCode}`;
      return new Response(JSON.stringify({ payment_url: paymentUrl }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, // 3. Include CORS headers in the final response
        status: 200,
      });
    } else {
      const errorMsg = data[0]?.msg || data.msg || JSON.stringify(data);
      throw new Error(`ToyyibPay Reject: ${errorMsg}`);
    }

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("Edge Function Error:", errorMessage);
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }, // 4. Include CORS headers in the error response
      status: 400,
    });
  }
});