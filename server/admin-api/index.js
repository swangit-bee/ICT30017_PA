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
  return \`whatsapp:+60\${digits}\`;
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
  bulkApprovedTemplateSid: process.env.TWILIO_BULK_APPROVED_TEMPLATE_SID,
  bulkRejectedTemplateSid: process.env.TWILIO_BULK_REJECTED_TEMPLATE_SID,
  bulkStatusBaseUrl: (process.env.BULK_STATUS_BASE_URL || '').replace(/\/$/, '')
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
    } else {
      const templateSid = notification_type === 'bulk_approved'
        ? twilioConfig.bulkApprovedTemplateSid
        : twilioConfig.bulkRejectedTemplateSid;

      const envName = notification_type === 'bulk_approved'
        ? 'TWILIO_BULK_APPROVED_TEMPLATE_SID'
        : 'TWILIO_BULK_REJECTED_TEMPLATE_SID';

      if (!templateSid || !/^HX[0-9a-fA-F]{32}$/.test(templateSid)) {
        return res.status(503).json({
          error: `Set ${envName} to the matching approved WhatsApp Content Template SID.`
        });
      }

      // Keep the variable order consistent with the approved templates already
      // referenced by the legacy Supabase function:
      // approved: {{1}} customer name, {{2}} bulk-status URL
      // rejected: {{1}} customer name, {{2}} reference, {{3}} rejection reason
      if (notification_type === 'bulk_approved') {
        let statusUrl;
        try {
          statusUrl = new URL(twilioConfig.bulkStatusBaseUrl);
        } catch {
          return res.status(503).json({
            error: 'Set BULK_STATUS_BASE_URL to the public HTTPS URL of the customer bulk-status page.'
          });
        }
        if (statusUrl.protocol !== 'https:' || ['localhost', '127.0.0.1'].includes(statusUrl.hostname)) {
          return res.status(503).json({
            error: 'BULK_STATUS_BASE_URL must be a public HTTPS URL that the customer can open.'
          });
        }
      }

      const contentVariables = notification_type === 'bulk_approved'
        ? {
            '1': customer_name || 'Customer',
            '2': `${twilioConfig.bulkStatusBaseUrl}/bulk-status.html?ref=${encodeURIComponent(reference)}`
          }
        : {
            '1': customer_name || 'Customer',
            '2': reference,
            '3': reason || 'No reason provided'
          };

      message = await client.messages.create({
        from: twilioConfig.from,
        to,
        contentSid: templateSid,
        contentVariables: JSON.stringify(contentVariables)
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
    const { refno, status, billcode, order_id } = req.body;
    
    console.log('ToyyibPay Callback Received:', req.body);

    if (status === '1') {
      console.log(`Payment Success for Order ${order_id}`);
    }

    return res.status(200).send('OK');
  } catch (err) {
    console.error('Callback Error:', err);
    return res.status(500).send('Error');
  }
});

// ==========================================

app.listen(PORT, () => console.log(`Admin API listening on port ${PORT}`));