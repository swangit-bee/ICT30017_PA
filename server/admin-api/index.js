require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const PORT = process.env.PORT || 8787;

// Twilio WhatsApp configuration
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_WHATSAPP_FROM = process.env.TWILIO_WHATSAPP_FROM;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment');
  process.exit(1);
}

// WhatsApp is optional for local/admin API operation. The notification route
// returns 503 until all Twilio credentials are configured server-side.
const twilioConfigured = Boolean(
  TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_WHATSAPP_FROM
);
if (!twilioConfigured) {
  console.warn('Twilio is not configured; WhatsApp notifications will be unavailable.');
}

const svc = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

// Send WhatsApp messages directly through Twilio's REST API. This avoids
// requiring an extra runtime package or an out-of-sync package lockfile.
async function sendWhatsAppMessage(to, body) {
  const credentials = Buffer.from(
    `${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`
  ).toString('base64');
  const payload = new URLSearchParams({
    From: TWILIO_WHATSAPP_FROM,
    To: to,
    Body: body
  });

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(TWILIO_ACCOUNT_SID)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: payload
    }
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error('Twilio message request failed');
    error.status = response.status;
    throw error;
  }
  return result;
}

const app = express();
const allowedOrigins = String(process.env.ALLOWED_ORIGINS || process.env.FRONTEND_URL || '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    // Permit server-to-server and local health requests without an Origin header.
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '32kb' }));

// Every endpoint that uses the service-role client for staff administration
// must independently authenticate the caller and verify an active admin row.
async function requireAdmin(req, res, next) {
  try {
    const authorization = req.headers.authorization || '';
    const accessToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';

    if (!accessToken) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { data: authData, error: authError } = await svc.auth.getUser(accessToken);
    if (authError || !authData?.user?.id) {
      return res.status(401).json({ error: 'Invalid or expired authentication token' });
    }

    const { data: employee, error: employeeError } = await svc
      .from('employees')
      .select('auth_id, role, status')
      .eq('auth_id', authData.user.id)
      .maybeSingle();

    if (employeeError) {
      console.error('Admin authorization lookup failed:', employeeError.message);
      return res.status(500).json({ error: 'Unable to verify administrator access' });
    }

    if (
      !employee ||
      String(employee.role || '').toLowerCase() !== 'admin' ||
      String(employee.status || '').toLowerCase() !== 'active'
    ) {
      return res.status(403).json({ error: 'Active administrator access required' });
    }

    req.adminUser = authData.user;
    next();
  } catch (error) {
    console.error('Admin authorization failed:', error.message);
    return res.status(500).json({ error: 'Unable to verify administrator access' });
  }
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

// Create staff with Supabase's invitation email; never generate or return a password.
app.post('/admin-api/staff', requireAdmin, async (req, res) => {
  let authId = null;
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();

    if (!name || name.length > 120 || !email || email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid name and email are required' });
    }
    if (phone.length > 40) {
      return res.status(400).json({ error: 'Phone number is too long' });
    }

    const redirectTo = process.env.STAFF_INVITE_REDIRECT_URL || (
      process.env.FRONTEND_URL
        ? `${process.env.FRONTEND_URL.replace(/\/$/, '')}/staff-set-password.html`
        : undefined
    );

    const { data: inviteData, error: inviteError } = await svc.auth.admin.inviteUserByEmail(
      email,
      {
        data: { full_name: name, role: 'staff' },
        ...(redirectTo ? { redirectTo } : {})
      }
    );

    if (inviteError || !inviteData?.user?.id) {
      return res.status(400).json({ error: inviteError?.message || 'Unable to send staff invitation' });
    }

    authId = inviteData.user.id;
    const { error: insertError } = await svc.from('employees').insert([{
      auth_id: authId,
      name,
      email,
      phone_number: phone || null,
      role: 'staff',
      status: 'invited',
      password_setup_required: true
    }]);

    if (insertError) {
      console.error('Employee insert failed after invitation:', insertError.message);
      await svc.auth.admin.deleteUser(authId).catch(() => {});
      return res.status(500).json({ error: 'Invitation was created but the employee record could not be saved. Please retry after checking the account.' });
    }

    return res.status(201).json({ ok: true, auth_id: authId, invitation_sent: true });
  } catch (error) {
    console.error('Create staff failed:', error.message);
    if (authId) await svc.auth.admin.deleteUser(authId).catch(() => {});
    return res.status(500).json({ error: 'Unable to create staff invitation' });
  }
});

// Generate a one-time recovery link for an authenticated administrator to deliver securely.
app.post('/admin-api/staff/:auth_id/reset', requireAdmin, async (req, res) => {
  try {
    const authId = String(req.params.auth_id || '');
    if (!authId || authId === req.adminUser.id) {
      return res.status(400).json({ error: 'A valid staff account is required' });
    }

    const { data: employee, error: employeeError } = await svc
      .from('employees')
      .select('auth_id, email, role, status')
      .eq('auth_id', authId)
      .maybeSingle();

    if (employeeError || !employee || String(employee.role || '').toLowerCase() !== 'staff' || String(employee.status || '').toLowerCase() === 'deleted') {
      return res.status(404).json({ error: 'Staff account not found' });
    }

    const redirectTo = process.env.STAFF_INVITE_REDIRECT_URL || (
      process.env.FRONTEND_URL
        ? `${process.env.FRONTEND_URL.replace(/\/$/, '')}/staff-set-password.html`
        : undefined
    );
    const { data, error } = await svc.auth.admin.generateLink({
      type: 'recovery',
      email: employee.email,
      options: redirectTo ? { redirectTo } : {}
    });

    if (error || !data?.properties?.action_link) {
      return res.status(400).json({ error: error?.message || 'Unable to generate password recovery link' });
    }

    const { error: updateError } = await svc.from('employees')
      .update({ password_setup_required: true, updated_at: new Date().toISOString() })
      .eq('auth_id', authId);
    if (updateError) return res.status(500).json({ error: 'Recovery link generated but staff record could not be updated' });

    // The link is returned only to an authenticated active admin; it is not logged or exposed publicly.
    return res.json({ ok: true, recovery_link: data.properties.action_link });
  } catch (error) {
    console.error('Staff password reset failed:', error.message);
    return res.status(500).json({ error: 'Unable to generate password recovery link' });
  }
});

// Update status. Only allow the explicit lifecycle values used by the staff portal.
app.patch('/admin-api/staff/:auth_id/status', requireAdmin, async (req, res) => {
  try {
    const authId = String(req.params.auth_id || '');
    const status = String(req.body?.status || '').toLowerCase();
    if (!authId || authId === req.adminUser.id) {
      return res.status(400).json({ error: 'A valid staff account is required' });
    }
    if (!['active', 'suspended'].includes(status)) {
      return res.status(400).json({ error: 'Status must be active or suspended. Use DELETE to remove a staff account.' });
    }

    const { data: target, error: lookupError } = await svc.from('employees')
      .select('auth_id, role, status')
      .eq('auth_id', authId)
      .maybeSingle();
    if (lookupError) {
      console.error('Staff lookup failed:', lookupError.message);
      return res.status(500).json({ error: 'Unable to verify staff account' });
    }
    if (!target || String(target.role || '').toLowerCase() !== 'staff') {
      return res.status(404).json({ error: 'Staff account not found' });
    }

    const previousStatus = String(target.status || 'invited').toLowerCase();
    if (previousStatus === 'deleted') {
      return res.status(409).json({ error: 'Deleted staff accounts cannot be reactivated. Create a new invitation instead.' });
    }
    if (status === 'active' && previousStatus !== 'suspended') {
      return res.status(409).json({ error: 'Only suspended staff accounts can be reactivated.' });
    }
    if (status === 'suspended' && previousStatus !== 'active') {
      return res.status(409).json({ error: 'Only active staff accounts can be suspended.' });
    }

    const { error: authUpdateError } = await svc.auth.admin.updateUserById(authId, {
      ban_duration: status === 'active' ? 'none' : '876000h'
    });
    if (authUpdateError) {
      return res.status(500).json({ error: 'Unable to update staff login access' });
    }

    const { error: dbError } = await svc.from('employees')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('auth_id', authId);
    if (dbError) {
      await svc.auth.admin.updateUserById(authId, {
        ban_duration: previousStatus === 'active' ? 'none' : '876000h'
      }).catch(() => {});
      return res.status(500).json({ error: 'Unable to update staff status' });
    }
    return res.json({ ok: true });
  } catch (error) {
    console.error('Staff status update failed:', error.message);
    return res.status(500).json({ error: 'Unable to update staff status' });
  }
});

// Soft delete
app.delete('/admin-api/staff/:auth_id', requireAdmin, async (req, res) => {
  try {
    const { auth_id } = req.params;
    const { hard } = req.query;
    if (!auth_id || auth_id === req.adminUser.id) return res.status(400).json({ error: 'A valid staff account is required' });
    const { data: target, error: lookupError } = await svc.from('employees')
      .select('auth_id, role, status')
      .eq('auth_id', auth_id)
      .maybeSingle();
    if (lookupError) {
      console.error('Staff delete lookup failed:', lookupError.message);
      return res.status(500).json({ error: 'Unable to verify staff account' });
    }
    if (!target || String(target.role || '').toLowerCase() !== 'staff') return res.status(404).json({ error: 'Staff account not found' });
    if (String(target.status || '').toLowerCase() === 'deleted') {
      return res.status(409).json({ error: 'Staff account is already removed' });
    }
    // Hard deletion is intentionally disabled: it can orphan related order/audit
    // records and is not needed by the staff portal. Use the reversible soft delete.
    if (hard === 'true') {
      return res.status(400).json({ error: 'Permanent deletion is disabled. Use the standard remove action.' });
    }
    const previousStatus = String(target.status || 'invited').toLowerCase();
    const { error: banError } = await svc.auth.admin.updateUserById(auth_id, {
      ban_duration: '876000h'
    });
    if (banError) return res.status(500).json({ error: 'Unable to disable staff login access' });

    const { error } = await svc.from('employees')
      .update({ status: 'deleted', updated_at: new Date().toISOString() })
      .eq('auth_id', auth_id);
    if (error) {
      console.error('Staff soft-delete failed:', error.message);
      // Keep Auth access and the employee record consistent if the DB write fails.
      await svc.auth.admin.updateUserById(auth_id, {
        ban_duration: previousStatus === 'active' ? 'none' : '876000h'
      }).catch(() => {});
      return res.status(500).json({ error: 'Unable to delete staff account' });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Unable to delete staff account' });
  }
});


// ==========================================
// WHATSAPP NOTIFICATION - ORDER READY
// ==========================================

app.post('/admin-api/notifications/order-ready', async (req, res) => {
  try {
    if (!twilioConfigured) {
      return res.status(503).json({ error: 'WhatsApp notifications are not configured on the server' });
    }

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
      !['staff', 'admin'].includes(String(employee.role || '').toLowerCase()) ||
      String(employee.status || '').toLowerCase() !== 'active'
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
      const twilioMessage = await sendWhatsAppMessage(whatsappTo, message);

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
        error: 'Failed to send WhatsApp notification'
      });
    }

  } catch (err) {
    console.error('Order-ready notification error:', err);

    return res.status(500).json({
      error: err.message || String(err)
    });
  }
});


/* Bulk-order WhatsApp notifications: Admin-only, database-backed, retryable. */
app.post('/admin-api/send-whatsapp', requireAdmin, async (req, res) => {
  let logId = null;
  try {
    const notificationType = String(req.body?.notification_type || '');
    const reference = String(req.body?.reference || '').trim();
    const allowed = ['bulk_approved', 'bulk_rejected'];
    if (!allowed.includes(notificationType) || !reference) {
      return res.status(400).json({ error: 'A valid bulk notification type and request reference are required.' });
    }
    const { data: order, error: orderError } = await svc
      .from('bulk_orders')
      .select('request_number, tracking_token, customer_name, customer_phone, pickup_date, pickup_time, status, rejection_reason')
      .eq('request_number', reference)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order) return res.status(404).json({ error: 'Bulk order request not found.' });
    if (!order.tracking_token) {
      return res.status(500).json({ error: 'The secure bulk order tracking link is unavailable for this request.' });
    }

    const frontendUrl = String(process.env.FRONTEND_URL || '').trim();
    if (!frontendUrl) {
      return res.status(503).json({ error: 'FRONTEND_URL is not configured; unable to create the customer status link.' });
    }
    const statusPageUrl = new URL('/bulk-status.html', frontendUrl.endsWith('/') ? frontendUrl : `${frontendUrl}/`);
    if (!['http:', 'https:'].includes(statusPageUrl.protocol)) {
      return res.status(503).json({ error: 'FRONTEND_URL must use HTTP or HTTPS.' });
    }
    statusPageUrl.searchParams.set('ref', order.request_number);
    statusPageUrl.searchParams.set('token', order.tracking_token);
    const statusLink = statusPageUrl.toString();

    const expectedStatus = notificationType === 'bulk_approved' ? 'approved' : 'rejected';
    if (order.status !== expectedStatus) {
      return res.status(409).json({ error: 'The bulk order status does not match this notification.' });
    }
    if (notificationType === 'bulk_rejected' && !String(req.body?.reason || order.rejection_reason || '').trim()) {
      return res.status(400).json({ error: 'A rejection reason is required.' });
    }

    const recipient = formatMalaysianWhatsAppNumber(order.customer_phone);
    const { count: priorAttempts, error: countError } = await svc
      .from('bulk_whatsapp_notifications')
      .select('id', { count: 'exact', head: true })
      .eq('request_number', reference)
      .eq('notification_type', notificationType);
    if (countError) throw countError;

    const { data: log, error: logError } = await svc
      .from('bulk_whatsapp_notifications')
      .insert({
        request_number: reference,
        notification_type: notificationType,
        recipient_phone: order.customer_phone,
        status: 'pending',
        attempt_count: (priorAttempts || 0) + 1
      })
      .select('id')
      .single();
    if (logError) throw logError;
    logId = log.id;

    if (!twilioConfigured) {
      const configError = 'Twilio WhatsApp is not configured on the server.';
      await svc.from('bulk_whatsapp_notifications')
        .update({ status: 'failed', error_message: configError, updated_at: new Date().toISOString() })
        .eq('id', logId);
      return res.status(503).json({ error: configError });
    }

    const customerName = String(order.customer_name || 'Customer').slice(0, 120);
    const pickupDate = order.pickup_date ? new Date(`${order.pickup_date}T00:00:00`).toLocaleDateString('en-MY', {
      day: 'numeric', month: 'short', year: 'numeric'
    }) : '';
    // pickup_time is a PostgreSQL local TIME value; format it without timezone conversion.
    const pickupTimeMatch = /^(\\d{2}):(\\d{2})/.exec(String(order.pickup_time || ''));
    const pickupTime = pickupTimeMatch
      ? `${Number(pickupTimeMatch[1]) % 12 || 12}:${pickupTimeMatch[2]} ${Number(pickupTimeMatch[1]) < 12 ? 'AM' : 'PM'}`
      : '';
    const pickupSchedule = [pickupDate, pickupTime].filter(Boolean).join(' at ');
    const message = notificationType === 'bulk_approved'
      ? [
          `Good news, ${customerName}!`,
          '',
          `Your M Coffee bulk order ${reference} has been approved.`,
          pickupSchedule ? `Requested pickup: ${pickupSchedule}` : '',
          '',
          'View your Bulk Order Status:',
          statusLink,
          '',
          'You can reopen this link anytime to check the latest approval and payment status.',
          'Payment has not yet been collected. Please contact M Coffee for payment arrangements.',
          'Thank you for choosing M Coffee!'
        ].filter(Boolean).join('\n')
      : [
          `Hi ${customerName},`,
          '',
          `Unfortunately, your Bulk Order ${reference} has been REJECTED by M Coffee.`,
          pickupSchedule ? `Requested pickup: ${pickupSchedule}` : '',
          '',
          `Reason: ${String(req.body?.reason || order.rejection_reason || 'Please contact M Coffee for more information').slice(0, 500)}`,
          '',
          'View your Bulk Order Status:',
          statusLink,
          '',
          'You can reopen this link anytime to review your bulk order details.',
          '',
          'We sincerely apologise for the inconvenience and appreciate your understanding.',
          'We hope to serve you again next time!',
          '',
          'Thank you for considering M Coffee.'
        ].join('\n');

    const sent = await sendWhatsAppMessage(recipient, message);
    const sentAt = new Date().toISOString();
    const { error: updateError } = await svc
      .from('bulk_whatsapp_notifications')
      .update({ status: 'sent', provider_sid: sent.sid || null, sent_at: sentAt, updated_at: sentAt, error_message: null })
      .eq('id', logId);
    if (updateError) console.error('Bulk WhatsApp log update failed:', updateError.message);

    return res.json({ ok: true, sid: sent.sid || null, status: sent.status || 'accepted' });
  } catch (error) {
    console.error('Bulk WhatsApp notification failed:', error.message);
    if (logId) {
      await svc.from('bulk_whatsapp_notifications')
        .update({ status: 'failed', error_message: String(error.message || 'Notification failed').slice(0, 1000), updated_at: new Date().toISOString() })
        .eq('id', logId);
    }
    return res.status(502).json({ error: error.message || 'WhatsApp notification failed.' });
  }
});


/* Bulk-order Ready WhatsApp notification.
   Staff/admin access is verified independently; only an approved, paid order
   with a verified ToyyibPay ledger entry and a persisted Ready transition can notify. */
app.post('/admin-api/notifications/bulk-order-ready', async (req, res) => {
  let logId = null;
  try {
    const authorization = req.headers.authorization || '';
    const accessToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';
    if (!accessToken) return res.status(401).json({ error: 'Authentication required' });

    const { data: authData, error: authError } = await svc.auth.getUser(accessToken);
    if (authError || !authData?.user?.id) {
      return res.status(401).json({ error: 'Invalid or expired authentication token' });
    }

    const { data: employee, error: employeeError } = await svc
      .from('employees')
      .select('auth_id, role, status, dashboard_access')
      .eq('auth_id', authData.user.id)
      .maybeSingle();
    if (employeeError) {
      console.error('Bulk Ready authorization lookup failed:', employeeError.message);
      return res.status(500).json({ error: 'Unable to verify staff access' });
    }

    const role = String(employee?.role || '').toLowerCase();
    const employeeStatus = String(employee?.status || '').toLowerCase();
    const allowedEmployee = ['active', 'approved'].includes(employeeStatus) &&
      (['admin', 'owner'].includes(role) || (role === 'staff' && employee.dashboard_access === true));
    if (!allowedEmployee) {
      return res.status(403).json({ error: 'Active staff dashboard access is required' });
    }

    if (!twilioConfigured) {
      return res.status(503).json({ error: 'WhatsApp notifications are not configured on the server' });
    }

    const requestNumber = String(req.body?.requestNumber || '').trim();
    if (!requestNumber) {
      return res.status(400).json({ error: 'requestNumber is required' });
    }

    const { data: order, error: orderError } = await svc
      .from('bulk_orders')
      .select('id, request_number, queue_number, customer_name, customer_phone, pickup_date, pickup_time, status, payment_status, paid_at, estimated_total, payment_bill_code, payment_reference')
      .eq('request_number', requestNumber)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order) return res.status(404).json({ error: 'Bulk order not found' });

    if (order.status !== 'approved' || order.payment_status !== 'paid' || !order.paid_at) {
      return res.status(409).json({ error: 'Bulk order must be approved and fully paid before it can be marked Ready' });
    }

    const { data: payment, error: paymentError } = await svc
      .from('bulk_payment_attempts')
      .select('status, bill_code, amount, gateway_reference, gateway_payload, paid_at')
      .eq('bulk_order_id', order.id)
      .maybeSingle();
    if (paymentError) throw paymentError;

    const verifiedPayment = payment &&
      payment.status === 'paid' &&
      payment.bill_code === order.payment_bill_code &&
      Number(payment.amount) === Number(order.estimated_total) &&
      payment.gateway_reference === order.payment_reference &&
      Boolean(payment.paid_at) &&
      String(payment.gateway_payload?.transaction_status || '') === '1';
    if (!verifiedPayment) {
      return res.status(409).json({ error: 'A verified ToyyibPay transaction is required before sending the Ready notification' });
    }

    const { data: latestPreparation, error: preparationError } = await svc
      .from('bulk_order_preparation_history')
      .select('preparation_status, changed_at')
      .eq('bulk_order_id', order.id)
      .order('changed_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (preparationError) throw preparationError;
    if (latestPreparation?.preparation_status !== 'ready') {
      return res.status(409).json({ error: 'Bulk order must be marked Ready in the staff workflow first' });
    }

    let recipient;
    try {
      recipient = formatMalaysianWhatsAppNumber(order.customer_phone);
    } catch (phoneError) {
      return res.status(400).json({ error: phoneError.message });
    }

    const { data: existingLog, error: existingError } = await svc
      .from('bulk_order_whatsapp_notification_logs')
      .select('id, status')
      .eq('bulk_order_id', order.id)
      .eq('notification_type', 'bulk_order_ready')
      .maybeSingle();
    if (existingError) throw existingError;
    if (existingLog?.id) {
      if (existingLog.status !== 'failed') {
        return res.status(409).json({ error: 'Bulk Ready WhatsApp notification has already been sent or is being processed' });
      }
      const { data: retryClaim, error: retryError } = await svc
        .from('bulk_order_whatsapp_notification_logs')
        .update({ status: 'pending', twilio_sid: null, sent_at: null })
        .eq('id', existingLog.id)
        .eq('status', 'failed')
        .select('id')
        .maybeSingle();
      if (retryError) throw retryError;
      if (!retryClaim?.id) {
        return res.status(409).json({ error: 'Bulk Ready WhatsApp notification is already being retried' });
      }
      logId = retryClaim.id;
    } else {
      const { data: log, error: logError } = await svc
        .from('bulk_order_whatsapp_notification_logs')
        .insert({ bulk_order_id: order.id, notification_type: 'bulk_order_ready', status: 'pending' })
        .select('id')
        .single();
      if (logError) {
        if (logError.code === '23505') {
          return res.status(409).json({ error: 'Bulk Ready WhatsApp notification has already been attempted' });
        }
        throw logError;
      }
      logId = log.id;
    }

    const pickupText = order.pickup_date
      ? String(order.pickup_date) + (order.pickup_time ? ' at ' + String(order.pickup_time).slice(0, 5) : '')
      : 'as arranged with M Coffee';
    const message = [
      `Hi ${String(order.customer_name || 'Customer').slice(0, 120)}!`,
      '',
      'Your M Coffee bulk order is ready for pickup.',
      '',
      `Bulk Order Reference: ${order.request_number}`,
      `Queue Number: ${order.queue_number || 'Not assigned'}`,
      `Scheduled Pickup: ${pickupText}`,
      '',
      'Please collect your order at M Coffee. Thank you!'
    ].join('\n');

    const sent = await sendWhatsAppMessage(recipient, message);
    const sentAt = new Date().toISOString();
    const { error: updateError } = await svc
      .from('bulk_order_whatsapp_notification_logs')
      .update({ status: 'sent', twilio_sid: sent.sid || null, sent_at: sentAt })
      .eq('id', logId);
    if (updateError) {
      console.error('Bulk Ready notification was sent but its audit log could not be updated:', updateError.message);
      return res.status(500).json({ error: 'WhatsApp was sent, but the notification log needs reconciliation' });
    }

    return res.json({ ok: true, sid: sent.sid || null, queueNumber: order.queue_number || null });
  } catch (error) {
    console.error('Bulk Ready WhatsApp notification failed:', error.message);
    if (logId) {
      await svc.from('bulk_order_whatsapp_notification_logs')
        .update({ status: 'failed' })
        .eq('id', logId);
    }
    return res.status(502).json({ error: error.message || 'Bulk Ready WhatsApp notification failed' });
  }
});

// Return safe, consistent errors for rejected origins and malformed requests.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error?.message === 'Origin not allowed by CORS') {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' });
  }
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({ error: 'Invalid JSON request body' });
  }
  console.error('Admin API request failed:', error?.message || 'Unknown error');
  return res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => console.log(`Admin API listening on port ${PORT}`));
