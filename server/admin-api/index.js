require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');
const twilio = require('twilio');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PORT = process.env.PORT || 8787;

// Twilio WhatsApp configuration
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_WHATSAPP_FROM = process.env.TWILIO_WHATSAPP_FROM;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment');
  process.exit(1);
}

// Check Twilio configuration
if (
  !TWILIO_ACCOUNT_SID ||
  !TWILIO_AUTH_TOKEN ||
  !TWILIO_WHATSAPP_FROM
) {
  console.error('Missing Twilio environment variables in .env');
  process.exit(1);
}

const svc = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

// Initialise Twilio client
const twilioClient = twilio(
  TWILIO_ACCOUNT_SID,
  TWILIO_AUTH_TOKEN
);

const app = express();
app.use(cors());
app.use(express.json());

function generateTempPassword(length = 12) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  let result = '';
  for (let i = 0; i < length; i++) result += alphabet[Math.floor(Math.random() * alphabet.length)];
  return result;
}

// Format Malaysian mobile numbers for WhatsApp
function formatMalaysianWhatsAppNumber(phone) {
  if (!phone) {
    throw new Error('Customer phone number is missing');
  }

  // Remove spaces, +, dashes and other non-digit characters
  let cleaned = String(phone).replace(/\D/g, '');

  // Convert local format: 0166674821 -> 166674821
  if (cleaned.startsWith('0')) {
    cleaned = cleaned.substring(1);
  }

  // Accept numbers already containing Malaysia country code
  else if (cleaned.startsWith('60')) {
    cleaned = cleaned.substring(2);
  }

  // Check that it is a Malaysian mobile number
  if (!/^1\d{8,9}$/.test(cleaned)) {
    throw new Error(
      'Invalid Malaysian mobile number. Please check the customer phone number.'
    );
  }

  // Return WhatsApp E.164 format
  return `whatsapp:+60${cleaned}`;
}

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
      // rollback user
      await svc.auth.admin.deleteUser(auth_id).catch(() => {});
      return res.status(500).json({ error: insertErr.message || insertErr });
    }

    // In production: send transactional email with tempPw and link to set password.
    // For local testing we return the temp password in the response (not secure for production).
    return res.json({ ok: true, auth_id, tempPassword: tempPw });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || String(err) });
  }
});

// Reset password: generate new temp password, update Auth and flag must_change_password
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

// Update status (suspend/reactivate/delete)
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
      // remove auth user and employee row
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
// WHATSAPP NOTIFICATION - ORDER READY
// ==========================================

app.post('/admin-api/notifications/order-ready', async (req, res) => {
  try {
    // 1. Verify staff authentication
    const authHeader = req.headers.authorization;

    const accessToken = authHeader?.startsWith('Bearer ')
      ? authHeader.substring(7)
      : null;

    if (!accessToken) {
      return res.status(401).json({
        error: 'Authentication required'
      });
    }

    const { data: authData, error: authError } =
      await svc.auth.getUser(accessToken);

    if (authError || !authData?.user) {
      return res.status(401).json({
        error: 'Invalid or expired authentication token'
      });
    }

    // 2. Verify staff role
    const { data: employee, error: employeeError } = await svc
      .from('employees')
      .select('auth_id, role, status')
      .eq('auth_id', authData.user.id)
      .maybeSingle();

    if (
      employeeError ||
      !employee ||
      !['staff', 'admin'].includes(employee.role) ||
      ['deleted', 'suspended', 'invited'].includes(employee.status)
    ) {
      return res.status(403).json({
        error: 'You are not authorised to send notifications'
      });
    }

    // 3. Get order ID from staff dashboard
    const { orderId } = req.body;

    if (!orderId) {
      return res.status(400).json({
        error: 'orderId is required'
      });
    }

    // 4. Retrieve order information from Supabase
    const { data: order, error: orderError } = await svc
      .from('orders')
      .select(`
        id,
        order_number,
        queue_number,
        customer_name,
        customer_phone,
        status
      `)
      .eq('id', orderId)
      .maybeSingle();

    if (orderError || !order) {
      return res.status(404).json({
        error: 'Order not found'
      });
    }

    // 5. Check order status
    if (order.status !== 'ready') {
      return res.status(400).json({
        error: 'Order must be marked as ready first'
      });
    }

    if (!order.customer_phone) {
      return res.status(400).json({
        error: 'Customer phone number is missing'
      });
    }

    // 6. Format customer WhatsApp number
  let whatsappTo;

  try {
    whatsappTo = formatMalaysianWhatsAppNumber(
      order.customer_phone
    );
  } catch (phoneError) {
    return res.status(400).json({
      error: phoneError.message
    });
  }

  console.log('WhatsApp recipient:', whatsappTo);
  console.log('WhatsApp sender:', TWILIO_WHATSAPP_FROM);

    // 7. Format queue number
    const queueNumber = order.queue_number
      ? `#${String(order.queue_number).padStart(3, '0')}`
      : 'Not assigned';

    // 8. Prevent duplicate notifications
    const { error: logError } = await svc
      .from('whatsapp_notification_logs')
      .insert({
        order_id: order.id,
        notification_type: 'order_ready',
        status: 'pending'
      });

    if (logError) {
      if (logError.code === '23505') {
        return res.status(409).json({
          error: 'Notification already sent or attempted'
        });
      }

      console.error('Notification log error:', logError);

      return res.status(500).json({
        error: 'Unable to record notification'
      });
    }

    // 9. Prepare WhatsApp message
    const customerName = order.customer_name || 'Customer';
    const orderReference = order.order_number || order.id;

    const message = `Hi ${customerName}! ☕

Your order is ready for pickup!

Queue Number: ${queueNumber}
Order Reference: ${orderReference}

Please collect your order at M Coffee.

Thank you!`;

    // 10. Send WhatsApp message using Twilio
    try {
      const twilioMessage = await twilioClient.messages.create({
        from: TWILIO_WHATSAPP_FROM,
        to: whatsappTo,
        body: message
      });

      // 11. Update notification log
      const { error: updateLogError } = await svc
        .from('whatsapp_notification_logs')
        .update({
          status: 'sent',
          sent_at: new Date().toISOString()
        })
        .eq('order_id', order.id)
        .eq('notification_type', 'order_ready');

      if (updateLogError) {
        console.error('Notification log update error:', updateLogError);
      }

      return res.json({
        ok: true,
        message: 'WhatsApp notification sent successfully',
        sid: twilioMessage.sid,
        queueNumber
      });

    } catch (twilioError) {
      console.error('Twilio error:', twilioError);

      // Remove failed pending record to allow retry
      await svc
        .from('whatsapp_notification_logs')
        .delete()
        .eq('order_id', order.id)
        .eq('notification_type', 'order_ready')
        .eq('status', 'pending');

      return res.status(500).json({
        error: 'Failed to send WhatsApp notification',
        details: twilioError.message
      });
    }

  } catch (err) {
    console.error('Order-ready notification error:', err);

    return res.status(500).json({
      error: err.message || String(err)
    });
  }
});

app.listen(PORT, () => console.log(`Admin API listening on port ${PORT}`));
