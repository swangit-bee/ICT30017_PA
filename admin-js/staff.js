// ── M Coffee Admin — Staff Management JS ──

const STAFF_TABLE = 'employees';
window.DATA = window.DATA || {};
let staffList = [];
let activeTab = 'all';
let inviteAuthClient = null;

function getAdminApiBaseUrl() {
  if (window.ADMIN_API_BASE_URL) {
    return String(window.ADMIN_API_BASE_URL).replace(/\/$/, '');
  }

  const configuredBase = document.querySelector('meta[name="admin-api-base-url"]')?.content?.trim();
  if (configuredBase) {
    return configuredBase.replace(/\/$/, '');
  }

  if (window.location && window.location.origin && !window.location.origin.startsWith('file:') && window.location.origin !== 'null') {
    return window.location.origin.replace(/\/$/, '');
  }

  return 'http://127.0.0.1:8787';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeStatus(status) {
  const value = String(status || 'active').toLowerCase();
  if (value === 'approved') return 'active';
  if (value === 'pending') return 'invited';
  if (['active', 'invited', 'suspended', 'deleted'].includes(value)) return value;
  return 'active';
}

function normalizeStaffRecord(record) {
  const joinDate = record.joinDate || record.createdAt || record.created_at || new Date().toISOString().slice(0, 10);
  return {
    ...record,
    id: String(record.id || ''),
    fullName: String(record.fullName || record.name || '').trim(),
    email: String(record.email || '').trim().toLowerCase(),
    phone: String(record.phone || record.phone_number || '').trim(),
    role: String(record.role || 'staff').trim().toLowerCase(),
    status: normalizeStatus(record.status),
    joinDate: String(joinDate).slice(0, 10)
  };
}

function normalizeStaffList(data) {
  const source = Array.isArray(data) ? data : Object.values(data || {});
  return source.map(normalizeStaffRecord).filter(item => item.id && item.fullName && item.email);
}

function getStatusUi(status) {
  const normalized = normalizeStatus(status);
  if (normalized === 'active') return { cls: 'badge-success', label: 'Active', details: 'Login Enabled' };
  if (normalized === 'invited') return { cls: 'badge-warning', label: 'Invited', details: 'Password Setup Pending' };
  if (normalized === 'suspended') return { cls: 'badge-danger', label: 'Suspended', details: 'Login Disabled' };
  return { cls: 'badge-muted', label: normalized || 'Unknown', details: '' };
}

function showStaffMessage(message, type = 'success') {
  if (typeof showToast === 'function') {
    showToast(message, type);
    return;
  }
  console[type === 'error' ? 'error' : 'log'](message);
}

function makeTempPassword(length = 10) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  let result = '';
  for (let index = 0; index < length; index += 1) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return result;
}

function makeUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback UUID v4
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function toStaffDatabaseRecord(record) {
  return {
    id: record.id,
    name: record.fullName,
    email: record.email,
    role: 'staff',
    status: record.status || 'invited',
    phone_number: record.phone || null,
    password_setup_required: true,
    date_added: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

function getSecondaryAuthClient() {
  if (inviteAuthClient) return inviteAuthClient;
  if (!window.supabaseLib || !window.supabaseLib.createClient) return null;

  inviteAuthClient = window.supabaseLib.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'mcoffee-staff-invite-auth'
    }
  });

  return inviteAuthClient;
}

function isAwaitingSetup(status) {
  return normalizeStatus(status) === 'invited';
}

function isSuspended(status) {
  return normalizeStatus(status) === 'suspended';
}

function isActive(status) {
  return normalizeStatus(status) === 'active';
}

async function requireAdminAccess() {
  const sessionResponse = await supabase.auth.getSession();
  const session = sessionResponse?.data?.session;

  const isLocalDev = window.location?.protocol === 'file:' || window.location?.hostname === 'localhost' || window.location?.hostname === '127.0.0.1';

  if (!session || !session.user) {
    if (isLocalDev) {
      window.currentUser = {
        id: 'local-admin',
        email: 'admin@gmail.com',
        role: 'admin'
      };
      return window.currentUser;
    }
    window.location.href = 'Login.html';
    return null;
  }

  const sessionEmail = String(session.user.email || '').toLowerCase();
  if (sessionEmail === 'admin@gmail.com') {
    window.currentUser = session.user;
    window.currentUser.role = 'admin';
    return session.user;
  }

  const { data: employee } = await supabase
    .from(STAFF_TABLE)
    .select('role, status')
    .eq('id', session.user.id)
    .maybeSingle();

  if (employee?.role === 'admin') {
    window.currentUser = session.user;
    window.currentUser.role = 'admin';
    return session.user;
  }

  await supabase.auth.signOut();
  window.location.href = 'Login.html';
  return null;
}

async function persistStaffRecord(record, successMessage, errorMessage) {
  const { error } = await supabase.from(STAFF_TABLE).upsert([toStaffDatabaseRecord(record)], { onConflict: 'id' });
  if (error) {
    showStaffMessage(errorMessage, 'error');
    return false;
  }

  showStaffMessage(successMessage, 'success');
  return true;
}

async function removeStaffRecord(id, successMessage, errorMessage) {
  const { error } = await supabase.from(STAFF_TABLE).delete().eq('id', id);
  if (error) {
    showStaffMessage(errorMessage, 'error');
    return false;
  }

  showStaffMessage(successMessage, 'success');
  return true;
}

document.addEventListener('DOMContentLoaded', async () => {
  createSidebar('staff');
  setHeaderDate();

  const openAddStaffButton = document.getElementById('open-add-staff-btn');
  if (openAddStaffButton) {
    openAddStaffButton.addEventListener('click', openAddStaff);
  }

  const addStaffForm = document.getElementById('add-staff-form');
  if (addStaffForm) {
    addStaffForm.addEventListener('submit', event => {
      event.preventDefault();
      saveStaff();
    });
  }

  const user = await requireAdminAccess();
  if (!user) return;

  loadData(STAFF_TABLE, [], (data) => {
    staffList = normalizeStaffList(data || []);
    window.DATA[STAFF_TABLE] = staffList;
    renderKPIs();
    renderStaff();

    watchData(STAFF_TABLE, data => {
      staffList = normalizeStaffList(data || []);
      window.DATA[STAFF_TABLE] = staffList;
      renderKPIs();
      renderStaff();
    });
  });
});

function renderKPIs() {
  document.getElementById('kpi-approved').textContent = staffList.filter(item => isActive(item.status)).length;
  document.getElementById('kpi-invited').textContent = staffList.filter(item => isAwaitingSetup(item.status)).length;
  document.getElementById('kpi-suspended').textContent = staffList.filter(item => isSuspended(item.status)).length;
}

function setTab(tab) {
  activeTab = tab;
  document.querySelectorAll('#staff-tabs .tab-btn').forEach((button, index) => {
    const tabOrder = ['all', 'active', 'invited', 'suspended'];
    button.classList.toggle('active', tabOrder[index] === tab);
  });
  renderStaff();
}

function getRecordMatchesTab(record) {
  if (activeTab === 'all') return true;
  if (activeTab === 'active') return isActive(record.status);
  if (activeTab === 'invited') return isAwaitingSetup(record.status);
  if (activeTab === 'suspended') return isSuspended(record.status);
  return true;
}

function renderStaff() {
  const search = String(document.getElementById('staff-search')?.value || '').toLowerCase();
  const filtered = staffList.filter(record => {
    const searchable = [record.fullName, record.email, record.phone, record.role, record.id].join(' ').toLowerCase();
    return getRecordMatchesTab(record) && searchable.includes(search);
  });

  const tbody = document.getElementById('staff-tbody');
  if (!tbody) return;

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state"><div class="empty-icon">👤</div><div class="empty-title">No staff found</div></div></td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(record => {
    const statusUi = getStatusUi(record.status);
    const initials = (record.fullName || 'NA')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(word => word[0])
      .join('')
      .toUpperCase() || 'NA';

    const safeName = escapeHtml(record.fullName);
    const safeEmail = escapeHtml(record.email);
    const safePhone = escapeHtml(record.phone || '—');
    const safeStatusDetails = escapeHtml(statusUi.details);
    const safeStatusLabel = escapeHtml(statusUi.label);

    const actions = isSuspended(record.status)
      ? `
        <div class="action-group">
          <button class="btn btn-success btn-sm" onclick="reactivateStaff('${record.id}')"><i class="fas fa-redo"></i> Reactivate</button>
          <button class="btn btn-danger btn-sm" onclick="deleteStaff('${record.id}')"><i class="fas fa-trash"></i> Delete</button>
        </div>`
      : `
        <div class="action-group">
          <button class="btn btn-danger btn-sm" onclick="suspendStaff('${record.id}')"><i class="fas fa-ban"></i> Suspend</button>
        </div>`;

    return `
      <tr class="${isSuspended(record.status) ? 'suspended-highlight' : ''}">
        <td>
          <div style="display:flex;align-items:center;gap:10px;">
            <div class="staff-avatar">${initials}</div>
            <div>
              <div style="font-weight:700;color:var(--text-primary);">${safeName}</div>
              <div style="font-size:0.72rem;color:var(--text-muted);">${escapeHtml(record.id)}</div>
            </div>
          </div>
        </td>
        <td style="font-size:0.82rem;">${safeEmail}</td>
        <td style="font-size:0.82rem;">${safePhone}</td>
        <td>
          <span class="badge ${statusUi.cls}">${safeStatusLabel}</span>
          ${safeStatusDetails ? `<div style="font-size:0.7rem;color:var(--text-muted);margin-top:4px;">${safeStatusDetails}</div>` : ''}
        </td>
        <td>${actions}</td>
      </tr>`;
  }).join('');
}

function openAddStaff() {
  ['sf-name', 'sf-phone', 'sf-email'].forEach(id => {
    const element = document.getElementById(id);
    if (element) element.value = '';
  });
  openModal('add-staff-modal');
}

async function saveStaff() {
  const fullName = document.getElementById('sf-name').value.trim();
  const phone = document.getElementById('sf-phone').value.trim();
  const email = document.getElementById('sf-email').value.trim().toLowerCase();

  if (!fullName || !email) {
    showStaffMessage('Please fill in all required fields.', 'error');
    return;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showStaffMessage('Please enter a valid email address.', 'error');
    return;
  }

  if (staffList.some(record => String(record.email || '').toLowerCase() === email)) {
    showStaffMessage('This email is already used by another staff account.', 'error');
    return;
  }

  const tempPassword = makeTempPassword();
  // Send create request to server admin API (server uses service_role key)
  try {
    const serverUrl = `${getAdminApiBaseUrl()}/admin-api/staff`;
    const resp = await fetch(serverUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: fullName, email, phone })
    });
    const body = await resp.json();
    if (!resp.ok) {
      console.error('Server error creating staff:', body);
      showStaffMessage(body.error || 'Failed to create staff on server.', 'error');
      return;
    }

    // Refresh staff list from Supabase (will require admin session)
    loadData(STAFF_TABLE, MOCK.staff, () => {
      staffList = normalizeStaffList(window.DATA[STAFF_TABLE] || MOCK.staff);
      window.DATA[STAFF_TABLE] = staffList;
      renderKPIs();
      renderStaff();
    });

    closeModal('add-staff-modal');
    showStaffMessage(`${fullName} added. Password email sent (or temp password returned for local testing).`, 'success');
    if (body.tempPassword) showStaffMessage(`Temp password: ${body.tempPassword}`, 'info');
  } catch (err) {
    console.error('Failed to create staff via server API:', err);
    const fallbackRecord = normalizeStaffRecord({
      id: makeUuid(),
      fullName,
      email,
      phone,
      status: 'invited'
    });

    const saved = await persistStaffRecord(
      fallbackRecord,
      `${fullName} added locally. Start the admin API to create the matching login account.`,
      'Failed to create staff.'
    );

    if (!saved) {
      showStaffMessage('Failed to create staff. Make sure the admin API is running on port 8787.', 'error');
      return;
    }

    closeModal('add-staff-modal');
  }
}

async function suspendStaff(id) {
  const record = staffList.find(item => item.id === id);
  if (!record) return;

  if (!confirm(`Suspend ${record.fullName}? They will lose login access.`)) return;

  const updatedRecord = { ...record, status: 'suspended' };
  const saved = await persistStaffRecord(updatedRecord, `${record.fullName} has been suspended.`, 'Failed to suspend staff.');
  if (!saved) return;

  staffList = staffList.map(item => item.id === id ? normalizeStaffRecord(updatedRecord) : item);
  window.DATA[STAFF_TABLE] = staffList;
  renderKPIs();
  renderStaff();
}

async function reactivateStaff(id) {
  const record = staffList.find(item => item.id === id);
  if (!record) return;

  const updatedRecord = { ...record, status: 'active' };
  const saved = await persistStaffRecord(updatedRecord, `${record.fullName} reactivated successfully.`, 'Failed to reactivate staff.');
  if (!saved) return;

  staffList = staffList.map(item => item.id === id ? normalizeStaffRecord(updatedRecord) : item);
  window.DATA[STAFF_TABLE] = staffList;
  renderKPIs();
  renderStaff();
}

async function deleteStaff(id) {
  const record = staffList.find(item => item.id === id);
  if (!record) return;

  if (!confirm(`Delete ${record.fullName} permanently? This cannot be undone.`)) return;

  const removed = await removeStaffRecord(id, `${record.fullName} removed from the database.`, 'Failed to delete staff.');
  if (!removed) return;

  staffList = staffList.filter(item => item.id !== id);
  window.DATA[STAFF_TABLE] = staffList;
  renderKPIs();
  renderStaff();
}
