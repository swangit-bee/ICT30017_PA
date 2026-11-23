require('dotenv').config();
const express = require('express');
const cors = require('cors');
const twilio = require('twilio');
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const PORT = process.env.PORT || 8787;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment');
  process.exit(1);
}

const svc = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const app = express();
app.use(cors());
app.use(express.json());

function generateTempPassword(length = 12) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  let result = '';
  for (let i = 0; i < length; i++) result += alphabet[Math.floor(Math.random() * alphabet.length)];
  return result;
}

// ==========================================
// EXISTING STAFF MANAGEMENT ROUTES
// ==========================================

// Create staff: creates auth user and inserts into employees table
app.post('/admin-api/staff', async (req, res) => {
  try {
    const { name, email, phone, created_by } = req.body;
    if (!name || !email) return res.status(400).json({ error: 'name and email required' });

    const tempPw = generateTempPassword();

    const createResp = await svc.auth.admin.createUser({
      email,
      password: tempPw,
      email_confirm: true,
      user_metadata: { full_name: name, role: 'staff' }
    });

    if (createResp.error) {
      return res.status(500).json({ error: createResp.error.message || createResp.error });
    }

    const auth_id = createResp.user?.id;

    const { error: insertErr } = await svc.from('employees').insert([{
      auth_id,
      name,
      email,
      phone_number: phone || null,
      role: 'staff',
      status: 'invited',
      password_setup_required: true
    }]);

    if (insertErr) {
      console.error('Insert error:', JSON.stringify(insertErr, null, 2));
      await svc.auth.admin.deleteUser(auth_id).catch(() => {});
      return res.status(500).json({ error: insertErr.message || insertErr });
    }

    return res.json({ ok: true, auth_id, tempPassword: tempPw });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || String(err) });
  }
});

// Reset password
app.post('/admin-api/staff/:auth_id/reset', async (req, res) => {
  try {
    const { auth_id } = req.params;
    if (!auth_id) return res.status(400).json({ error: 'auth_id required' });

    const tempPw = generateTempPassword();
    const { error: updateErr } = await svc.auth.admin.updateUserById(auth_id, { password: tempPw });
    if (updateErr) return res.status(500).json({ error: updateErr.message || updateErr });

    const { error: dbErr } = await svc.from('employees').update({ password_setup_required: true, updated_at: new Date().toISOString() }).eq('auth_id', auth_id);
    if (dbErr) return res.status(500).json({ error: dbErr.message || dbErr });

    return res.json({ ok: true, tempPassword: tempPw });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || String(err) });
  }
});

// Update status
app.patch('/admin-api/staff/:auth_id/status', async (req, res) => {
  try {
    const { auth_id } = req.params;
    const { status } = req.body;
    if (!auth_id || !status) return res.status(400).json({ error: 'auth_id and status required' });
    const { error } = await svc.from('employees').update({ status, updated_at: new Date().toISOString() }).eq('auth_id', auth_id);
    if (error) return res.status(500).json({ error: error.message || error });
    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || String(err) });
  }
});

// Soft delete
app.delete('/admin-api/staff/:auth_id', async (req, res) => {
  try {
    const { auth_id } = req.params;
    const { hard } = req.query;
    if (!auth_id) return res.status(400).json({ error: 'auth_id required' });
    if (hard === 'true') {
      const { error: delAuthErr } = await svc.auth.admin.deleteUser(auth_id).catch(e => ({ error: e }));
      const { error: delRowErr } = await svc.from('employees').delete().eq('auth_id', auth_id);
      if (delAuthErr || delRowErr) return res.status(500).json({ error: delAuthErr || delRowErr });
      return res.json({ ok: true });
    }
    const { error } = await svc.from('employees').update({ status: 'deleted', updated_at: new Date().toISOString() }).eq('auth_id', auth_id);
    if (error) return res.status(500).json({ error: error.message || error });
    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || String(err) });
  }
});

// ==========================================
// NEW ROUTES FOR NASHRIQ (BULK ORDER & PAYMENT)
// ==========================================

// 1. Send WhatsApp notifications through the Twilio Sandbox.
function formatWhatsAppNumber(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (!digits) throw new Error('Customer phone number is required');
  if (digits.startsWith('60')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  if (!/^1\d{8,9}$/.test(digits)) {
    throw new Error('Enter a valid Malaysian mobile number, e.g. 0123456789');
  }
  return `whatsapp:+60${digits}`;
}

async function requireAdmin(req, res, next) {
  try {
    const authorization = req.headers.authorization || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    if (!token) return res.status(401).json({ error: 'Authentication required. Please sign in again.' });
    if (!ADMIN_EMAIL) return res.status(503).json({ error: 'Set ADMIN_EMAIL in the admin API environment.' });
    const { data, error } = await svc.auth.getUser(token);
    if (error || !data?.user) return res.status(401).json({ error: 'Your session is invalid or expired. Please sign in again.' });
    if (String(data.user.email || '').trim().toLowerCase() !== ADMIN_EMAIL) {
      return res.status(403).json({ error: 'Only the configured admin account can send bulk WhatsApp notifications.' });
    }
    return next();
  } catch (err) {
    console.error('Admin authentication error:', err);
    return res.status(500).json({ error: 'Unable to verify admin session.' });
  }
}

const twilioConfig = {
  accountSid: process.env.TWILIO_ACCOUNT_SID,
  authToken: process.env.TWILIO_AUTH_TOKEN,
  from: process.env.TWILIO_WHATSAPP_FROM,
};

app.post('/admin-api/send-whatsapp', requireAdmin, async (req, res) => {
  try {
    const {
      phone,
      notification_type,
      reference,
      customer_name,
      reason,
      pickup_date
    } = req.body || {};

    const allowedTypes = ['order_placed', 'bulk_approved', 'bulk_rejected'];
    if (!phone || !allowedTypes.includes(notification_type) || !reference) {
      return res.status(400).json({
        error: 'phone, a valid notification_type and reference are required'
      });
    }

    if (!twilioConfig.accountSid || !twilioConfig.authToken || !twilioConfig.from) {
      return res.status(503).json({
        error: 'Twilio is not fully configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_WHATSAPP_FROM.'
      });
    }

    const to = formatWhatsAppNumber(phone);
    const client = twilio(twilioConfig.accountSid, twilioConfig.authToken);
    let message;

    if (notification_type === 'order_placed') {
      // Free-form messages only work while the WhatsApp 24-hour customer-service window is open.
      const body = [
        `Hi ${customer_name || 'Customer'}!`,
        '',
        'We have received your order at M Coffee.',
        `Order Reference: ${reference}`,
        `Pickup: ${pickup_date || 'To be confirmed'}`,
        'Payment is pending confirmation.',
        '',
        'Thank you for ordering with M Coffee!'
      ].join('\\n');

      message = await client.messages.create({
        from: twilioConfig.from,
        to,
        body
      });
    } else if (notification_type === 'bulk_approved') {
      // Plain-text messages are suitable for Sandbox testing only while the
      // customer's WhatsApp 24-hour customer-service window is open.
      const body = [
        `Good news, ${customer_name || 'Customer'}!`,
        '',
        `Your Bulk Order ${reference} has been APPROVED by M Coffee.`,
        pickup_date ? `Pickup Date: ${pickup_date}` : null,
        'Please proceed to payment to confirm your order.',
        '',
        'Thank you for choosing M Coffee!'
      ].filter(Boolean).join('\n');

      message = await client.messages.create({
        from: twilioConfig.from,
        to,
        body
      });
    } else {
      // Plain-text rejection notification for Sandbox testing.
      const body = [
        `Hi ${customer_name || 'Customer'},`,
        '',
        `Unfortunately, your Bulk Order ${reference} has been REJECTED by M Coffee.`,
        `Reason: ${reason || 'No reason provided'}`,
        '',
        'Please contact us for more details.'
      ].join('\n');

      message = await client.messages.create({
        from: twilioConfig.from,
        to,
        body
      });
    }

    return res.json({
      ok: true,
      sid: message.sid,
      status: message.status
    });
  } catch (err) {
    console.error('Twilio WhatsApp error:', err);
    return res.status(500).json({
      error: err.message || 'Failed to send WhatsApp notification'
    });
  }
});

// 2. Create ToyyibPay Bill (TEMPORARILY BYPASSED FOR TESTING)
app.post('/admin-api/create-toyyibpay', async (req, res) => {
  try {
    // ==========================================
    // TEMPORARY BYPASS START
    // ==========================================
    console.log("Bypassing ToyyibPay for demo purposes.");
    
    setTimeout(() => {
      return res.json({ 
        ok: true, 
        payment_url: "/bulk-status.html" 
      });
    }, 1000);
    
    return; 
    // ==========================================
    // TEMPORARY BYPASS END
    // ==========================================

    /*
    // --- REAL TOYYIBPAY CODE (Uncomment this once account is verified) ---
    const { order_number, customer_name, customer_email, customer_phone, amount } = req.body;

    if (!order_number || !amount) {
      return res.status(400).json({ error: 'Missing order number or amount' });
    }

    const formData = new URLSearchParams();
    formData.append("userSecretKey", process.env.TOYYIBPAY_SECRET_KEY);
    formData.append("categoryCode", process.env.TOYYIBPAY_CATEGORY_CODE);
    formData.append("billName", "M Coffee Order"); 
    formData.append("billDescription", "Payment for " + order_number); 
    formData.append("billPriceSetting", "1"); 
    formData.append("billPayorInfo", "1"); 
    formData.append("billAmount", Math.round(amount * 100).toString()); 
    formData.append("billPaymentChannel", "0"); 
    
    formData.append("billReturnUrl", "http://127.0.0.1:5503/tracking.html"); 
    formData.append("billCallbackUrl", "http://127.0.0.1:8787/admin-api/toyyibpay-callback");
    formData.append("billExternalReferenceNo", order_number); 

    formData.append("billTo", customer_name);
    formData.append("billEmail", customer_email);
    formData.append("billPhone", customer_phone);

    const response = await fetch("https://dev.toyyibpay.com/index.php/api/createBill", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData
    });

    const data = await response.json();

    if (data.status === 'error') {
      throw new Error(`ToyyibPay Error: ${data.msg}`);
    }

    if (data && data[0] && data[0].BillCode) {
      const payment_url = `https://dev.toyyibpay.com/${data[0].BillCode}`;
      return res.json({ ok: true, payment_url });
    } else {
      throw new Error("Failed to create ToyyibPay bill. Response: " + JSON.stringify(data));
    }
    */
    
  } catch (err) {
    console.error('ToyyibPay Error:', err);
    return res.status(500).json({ error: err.message || String(err) });
  }
});

// 3. ToyyibPay Callback (Webhook)
app.post('/admin-api/toyyibpay-callback', async (req, res) => {
  try {
    const { refno, status, billcode, order_id } = req.body || {};
    const requestNumber = String(order_id || refno || '').trim();

    console.log('ToyyibPay Callback Received:', {
      refno, status, billcode, order_id
    });

    if (!requestNumber) {
      return res.status(400).send('Missing order reference');
    }

    // ToyyibPay status "1" means successful payment. The update is idempotent:
    // repeated success callbacks keep the order marked as paid.
    if (String(status) === '1') {
      const paidAt = new Date().toISOString();
      const orderUpdate = {
        payment_status: 'paid',
        paid_at: paidAt,
        payment_reference: refno ? String(refno) : null,
        payment_bill_code: billcode ? String(billcode) : null,
        payment_updated_at: paidAt
      };

      const { data: order, error: orderError } = await svc
        .from('bulk_orders')
        .update(orderUpdate)
        .eq('request_number', requestNumber)
        .select('id, request_number')
        .maybeSingle();

      if (orderError) throw orderError;
      if (!order) {
        console.warn('ToyyibPay callback order not found:', requestNumber);
        return res.status(404).send('Order not found');
      }

      // Keep the payment ledger in sync when a real bill attempt exists.
      let attemptQuery = svc
        .from('bulk_payment_attempts')
        .update({
          status: 'paid',
          gateway_reference: refno ? String(refno) : null,
          gateway_payload: req.body || {},
          paid_at: paidAt,
          updated_at: paidAt
        })
        .eq('request_number', requestNumber);

      if (billcode) attemptQuery = attemptQuery.eq('bill_code', String(billcode));
      const { error: attemptError } = await attemptQuery;
      if (attemptError) throw attemptError;

      console.log(`Payment marked paid for bulk order ${requestNumber}`);
    }

    return res.status(200).send('OK');
  } catch (err) {
    console.error('ToyyibPay Callback Error:', err);
    return res.status(500).send('Error');
  }
});

// ==========================================

app.listen(PORT, () => console.log(`Admin API listening on port ${PORT}`));