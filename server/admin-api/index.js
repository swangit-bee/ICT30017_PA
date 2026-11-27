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

function buildCustomerTrackingUrl(page, parameters) {
  const configuredBaseUrl = String(process.env.CUSTOMER_BASE_URL || '').trim();
  if (!configuredBaseUrl) return null;
  try {
    const baseUrl = new URL(configuredBaseUrl.endsWith('/') ? configuredBaseUrl : configuredBaseUrl + '/');
    if (baseUrl.protocol !== 'https:' || baseUrl.username || baseUrl.password) return null;
    const trackingUrl = new URL(page, baseUrl);
    for (const [key, value] of Object.entries(parameters)) {
      if (value === undefined || value === null || String(value).trim() === '') return null;
      trackingUrl.searchParams.set(key, String(value));
    }
    return trackingUrl.toString();
  } catch {
    return null;
  }
}

function formatBulkPickup(dateValue, timeValue) {
  if (!dateValue) return '';
  const date = new Date(`${String(dateValue).slice(0, 10)}T12:00:00+08:00`);
  const dateText = Number.isNaN(date.getTime())
    ? String(dateValue)
    : new Intl.DateTimeFormat('en-MY', {
        timeZone: 'Asia/Kuching',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      }).format(date);
  if (!timeValue) return dateText;
  const [hours, minutes] = String(timeValue).slice(0, 5).split(':').map(Number);
  const timeText = `${hours % 12 || 12}:${String(minutes || 0).padStart(2, '0')} ${hours >= 12 ? 'PM' : 'AM'}`;
  return `${dateText} at ${timeText}`;
}

app.post('/admin-api/send-whatsapp', requireAdmin, async (req, res) => {
  try {
    const {
      phone,
      notification_type,
      reference,
      customer_name,
      reason,
      pickup_date,
      pickup_time,
      queue_number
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
      ].join('\n');

      message = await client.messages.create({
        from: twilioConfig.from,
        to,
        body
      });
    } else if (notification_type === 'bulk_approved') {
      // Plain-text messages are suitable for Sandbox testing only while the
      // customer's WhatsApp 24-hour customer-service window is open.
      const pickup = formatBulkPickup(pickup_date, pickup_time);
      const body = [
        `Hello ${customer_name || 'Customer'},`,
        '',
        'Your M Coffee bulk order request has been approved.',
        '',
        'ORDER DETAILS',
        `Order Reference: ${reference}`,
        `Queue Number: ${queue_number || 'To be confirmed'}`,
        pickup ? `Scheduled Pickup: ${pickup}` : null,
        '',
        'You may now proceed with payment to confirm your booking.',
        'Your order will only be confirmed once payment is successful.',
        '',
        'Thank you for choosing M Coffee.'
      ].filter(Boolean).join('\n');

      message = await client.messages.create({
        from: twilioConfig.from,
        to,
        body
      });
    } else {
      // Original concise bulk rejection message.
      const body = [
        `Hi ${customer_name || 'Customer'},`,
        '',
        `Unfortunately, your Bulk Order ${reference} has been REJECTED by M Coffee.`,
        `Reason: ${reason || 'Please contact M Coffee for more information.'}`,
        '',
        'We sincerely apologise for the inconvenience and appreciate your understanding.',
        'We hope to serve you again next time!',
        'Thank you for considering M Coffee.'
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


/**
 * Send a WhatsApp message after a normal order has successfully changed to Ready.
 * Status/payment checks and the unique notification log keep this independent
 * from the staff status/countdown workflow.
 */
app.post('/admin-api/notifications/order-ready', async (req, res) => {
  try {
    const authorization = req.headers.authorization || '';
    const accessToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';

    if (!accessToken) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const { data: authData, error: authError } = await svc.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }

    const { data: employee, error: employeeError } = await svc
      .from('employees')
      .select('auth_id, role, status')
      .eq('auth_id', authData.user.id)
      .maybeSingle();

    if (
      employeeError ||
      !employee ||
      !['staff', 'admin'].includes(String(employee.role || '').toLowerCase()) ||
      !['active', 'approved'].includes(String(employee.status || '').toLowerCase())
    ) {
      return res.status(403).json({ error: 'You are not authorised to send notifications.' });
    }

    const orderId = req.body?.orderId;
    if (!orderId || !/^\d+$/.test(String(orderId))) {
      return res.status(400).json({ error: 'A valid orderId is required.' });
    }

    const { data: order, error: orderError } = await svc
      .from('orders')
      .select('id, order_number, queue_number, customer_name, customer_phone, pickup_mode, pickup_time, tracking_token, status, payment_status')
      .eq('id', orderId)
      .maybeSingle();

    if (orderError || !order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    if (String(order.status || '').toLowerCase() !== 'ready') {
      return res.status(409).json({ error: 'The order must be Ready before notifying the customer.' });
    }

    if (String(order.payment_status || '').toLowerCase() !== 'paid') {
      return res.status(409).json({ error: 'Only successfully paid orders can receive this notification.' });
    }

    if (!order.customer_phone) {
      return res.status(400).json({ error: 'Customer phone number is missing.' });
    }

    if (!twilioConfig.accountSid || !twilioConfig.authToken || !twilioConfig.from) {
      return res.status(503).json({ error: 'Twilio is not fully configured on the Admin API.' });
    }

    const to = formatWhatsAppNumber(order.customer_phone);
    const trackingUrl = buildCustomerTrackingUrl('tracking.html', {
      orderId: order.id,
      token: order.tracking_token
    });
    if (!trackingUrl) console.warn('Order Ready WhatsApp will be sent without a tracking link: CUSTOMER_BASE_URL or tracking token is missing/invalid.');

    const pickupMode = String(order.pickup_mode || '').trim().toLowerCase();
    const isScheduledOrder = ['schedule', 'scheduled'].includes(pickupMode) || Boolean(order.pickup_time);
    const notificationType = isScheduledOrder ? 'scheduled_order_ready' : 'order_ready';

    const { error: logError } = await svc
      .from('whatsapp_notification_logs')
      .insert({
        order_id: order.id,
        notification_type: notificationType,
        status: 'pending'
      });

    if (logError) {
      if (logError.code === '23505') {
        return res.status(409).json({ error: 'An Order Ready notification has already been attempted for this order.' });
      }
      console.error('Order Ready notification log error:', logError);
      return res.status(500).json({ error: 'Unable to record the notification attempt.' });
    }

    const queueNumber = order.queue_number != null
      ? `#${String(order.queue_number).padStart(3, '0')}`
      : 'Not assigned';
    const orderReference = order.order_number || order.id;
    const scheduledPickupText = order.pickup_time
      ? new Intl.DateTimeFormat('en-MY', {
          timeZone: 'Asia/Kuching',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true
        }).format(new Date(order.pickup_time))
      : 'Please refer to your confirmed pickup schedule.';

    const messageBody = isScheduledOrder
      ? [
          `Hi ${order.customer_name || 'Customer'}!`,
          '',
          'Your scheduled M Coffee order is now ready for pickup.',
          `Order Reference: ${orderReference}`,
          `Queue Number: ${queueNumber}`,
          `Scheduled Pickup: ${scheduledPickupText}`,
          'Please collect your order at the scheduled time.',
          ...(trackingUrl ? ['', 'TRACK YOUR ORDER', trackingUrl, 'Tap the link above to view your order status.'] : []),
          '',
          'Thank you for choosing M Coffee!'
        ].join('\n')
      : [
          `Hi ${order.customer_name || 'Customer'}!`,
          '',
          'Your M Coffee order is ready for pickup.',
          `Order: ${orderReference}`,
          `Queue Number: ${queueNumber}`,
          'Please collect your order at M Coffee.',
          ...(trackingUrl ? ['', 'TRACK YOUR ORDER', trackingUrl, 'Tap the link above to view your order status.'] : []),
          '',
          'Thank you for choosing M Coffee!'
        ].join('\n');

    try {
      const message = await twilio(twilioConfig.accountSid, twilioConfig.authToken)
        .messages.create({
          from: twilioConfig.from,
          to,
          body: messageBody
        });

      const { error: updateLogError } = await svc
        .from('whatsapp_notification_logs')
        .update({ status: 'sent', sent_at: new Date().toISOString() })
        .eq('order_id', order.id)
        .eq('notification_type', notificationType)
        .eq('status', 'pending');

      if (updateLogError) {
        console.error('Order Ready log update error after Twilio accepted message:', updateLogError);
      }

      return res.json({ ok: true, sid: message.sid, status: message.status, queueNumber });
    } catch (twilioError) {
      console.error('Order Ready Twilio error:', twilioError);
      await svc
        .from('whatsapp_notification_logs')
        .delete()
        .eq('order_id', order.id)
        .eq('notification_type', notificationType)
        .eq('status', 'pending');

      return res.status(502).json({ error: 'Order status was saved, but WhatsApp delivery failed.' });
    }
  } catch (err) {
    console.error('Order Ready notification route error:', err);
    return res.status(500).json({ error: 'Unable to send Order Ready notification.' });
  }
});


/**
 * Send a WhatsApp message only after a paid bulk order has successfully reached Ready.
 * The separate bulk notification ledger prevents duplicate payment/ready messages.
 */
app.post('/admin-api/notifications/bulk-order-ready', async (req, res) => {
  try {
    const authorization = req.headers.authorization || '';
    const accessToken = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    if (!accessToken) return res.status(401).json({ error: 'Authentication required.' });

    const { data: authData, error: authError } = await svc.auth.getUser(accessToken);
    if (authError || !authData?.user) return res.status(401).json({ error: 'Invalid or expired authentication token.' });

    const { data: employee, error: employeeError } = await svc.from('employees')
      .select('auth_id,role,status').eq('auth_id', authData.user.id).maybeSingle();
    if (employeeError || !employee ||
        !['staff','admin'].includes(String(employee.role || '').toLowerCase()) ||
        !['active','approved'].includes(String(employee.status || '').toLowerCase())) {
      return res.status(403).json({ error: 'You are not authorised to send notifications.' });
    }

    const requestNumber = String(req.body?.requestNumber || '').trim();
    if (!requestNumber) return res.status(400).json({ error: 'A valid bulk order reference is required.' });

    const { data: order, error: orderError } = await svc.from('bulk_orders')
      .select('id,request_number,queue_number,customer_name,customer_phone,pickup_date,pickup_time,tracking_token,status,payment_status,paid_at,payment_reference,estimated_total,payment_bill_code')
      .eq('request_number', requestNumber).maybeSingle();
    if (orderError || !order) return res.status(404).json({ error: 'Bulk order not found.' });
    if (order.status !== 'approved' || order.payment_status !== 'paid' || !order.paid_at) {
      return res.status(409).json({ error: 'Only approved and successfully paid bulk orders can receive this notification.' });
    }

    const { data: payment, error: paymentError } = await svc.from('bulk_payment_attempts')
      .select('status,bill_code,amount,gateway_reference,gateway_payload')
      .eq('bulk_order_id', order.id).eq('status', 'paid').maybeSingle();
    if (paymentError || !payment || payment.bill_code !== order.payment_bill_code ||
        Number(payment.amount) !== Number(order.estimated_total) ||
        payment.gateway_reference !== order.payment_reference ||
        payment.gateway_payload?.transaction_status !== '1') {
      return res.status(409).json({ error: 'Verified ToyyibPay settlement could not be confirmed.' });
    }

    const { data: ready, error: readyError } = await svc.from('bulk_order_preparation_history')
      .select('bulk_order_id').eq('bulk_order_id', order.id).eq('preparation_status', 'ready').maybeSingle();
    if (readyError || !ready) return res.status(409).json({ error: 'The bulk order must be Ready before notifying the customer.' });
    if (!order.customer_phone) return res.status(400).json({ error: 'Customer phone number is missing.' });
    if (!twilioConfig.accountSid || !twilioConfig.authToken || !twilioConfig.from) {
      return res.status(503).json({ error: 'Twilio is not fully configured on the Admin API.' });
    }

    const to = formatWhatsAppNumber(order.customer_phone);
    const trackingUrl = buildCustomerTrackingUrl('bulk-status.html', {
      ref: order.request_number,
      token: order.tracking_token
    });
    if (!trackingUrl) console.warn('Bulk Order Ready WhatsApp will be sent without a tracking link: CUSTOMER_BASE_URL or tracking token is missing/invalid.');

    const pickupDateText = order.pickup_date
      ? new Intl.DateTimeFormat('en-MY', {
          timeZone: 'Asia/Kuching',
          day: 'numeric',
          month: 'long',
          year: 'numeric'
        }).format(new Date(String(order.pickup_date) + 'T12:00:00+08:00'))
      : 'your confirmed date';
    const rawPickupTime = String(order.pickup_time || '').slice(0, 5);
    let pickupTimeText = '';
    if (rawPickupTime) {
      const [pickupHours, pickupMinutes] = rawPickupTime.split(':').map(Number);
      const hour12 = pickupHours % 12 || 12;
      const period = pickupHours >= 12 ? 'PM' : 'AM';
      pickupTimeText = `${hour12}:${String(pickupMinutes).padStart(2, '0')} ${period}`;
    }
    const pickupText = order.pickup_date
      ? pickupDateText + (pickupTimeText ? ' at ' + pickupTimeText : '')
      : 'your confirmed pickup schedule';
    const { error: logError } = await svc.from('bulk_order_whatsapp_notification_logs')
      .insert({ bulk_order_id: order.id, notification_type: 'bulk_order_ready', status: 'pending' });
    if (logError) {
      if (logError.code === '23505') return res.status(409).json({ error: 'A Bulk Order Ready notification has already been attempted.' });
      console.error('Bulk Order Ready log insert failed:', logError);
      return res.status(500).json({ error: 'Unable to record the notification attempt.' });
    }

    try {
      const message = await twilio(twilioConfig.accountSid, twilioConfig.authToken).messages.create({
        from: twilioConfig.from, to,
        body: [
          `Hi ${order.customer_name || 'Customer'}!`, '',
          'Good news! Your M Coffee bulk order is ready for collection.',
          '',
          'ORDER DETAILS',
          `Order Reference: ${order.request_number}`,
          `Queue Number: ${order.queue_number || 'Not assigned'}`,
          `Scheduled Pickup: ${pickupText}`,
          '',
          ...(trackingUrl ? ['', 'TRACK YOUR BULK ORDER', trackingUrl, 'Tap the link above to view your bulk order status.'] : []),
           'When you arrive, please let our staff know your queue number.',
          '',
          'Thank you for choosing M Coffee!'
        ].join('\n')
      });
      const { error: logUpdateError } = await svc.from('bulk_order_whatsapp_notification_logs')
        .update({ status: 'sent', twilio_sid: message.sid, sent_at: new Date().toISOString() })
        .eq('bulk_order_id', order.id).eq('notification_type', 'bulk_order_ready').eq('status', 'pending');
      if (logUpdateError) console.error('Bulk Order Ready log update failed:', logUpdateError);
      return res.json({ ok: true, sid: message.sid, status: message.status });
    } catch (twilioError) {
      console.error('Bulk Order Ready Twilio error:', twilioError);
      await svc.from('bulk_order_whatsapp_notification_logs').delete()
        .eq('bulk_order_id', order.id).eq('notification_type', 'bulk_order_ready').eq('status', 'pending');
      return res.status(502).json({ error: 'Bulk order status was saved, but WhatsApp delivery failed.' });
    }
  } catch (err) {
    console.error('Bulk Order Ready notification route error:', err);
    return res.status(500).json({ error: 'Unable to send Bulk Order Ready notification.' });
  }
});

// Payments are handled by the Supabase Edge Function. These former routes
// intentionally fail closed so stale clients cannot bypass gateway verification.
app.post('/admin-api/create-toyyibpay', (_req, res) => {
  return res.status(410).json({ error: 'Use the secure Supabase payment endpoint.' });
});
app.post('/admin-api/toyyibpay-callback', (_req, res) => {
  return res.status(410).send('Use the secure Supabase callback endpoint.');
});

app.listen(PORT, () => console.log(`Admin API listening on port ${PORT}`));