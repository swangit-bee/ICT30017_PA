require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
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

app.listen(PORT, () => console.log(`Admin API listening on port ${PORT}`));
