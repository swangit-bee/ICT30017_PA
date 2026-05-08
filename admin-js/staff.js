// ── M Coffee Admin — Staff Management JS ──

let staffList = [];
let activeTab = 'all';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildNextStaffId() {
  const maxNumber = staffList.reduce((max, item) => {
    const match = String(item.id || '').match(/^ST(\d+)$/i);
    if (!match) return max;
    const num = Number(match[1]);
    return Number.isFinite(num) ? Math.max(max, num) : max;
  }, 0);
  return `ST${String(maxNumber + 1).padStart(3, '0')}`;
}

function getStatusUi(status) {
  if (status === 'approved') return { cls: 'badge-success', label: 'Active', details: 'Login Enabled' };
  if (status === 'pending') return { cls: 'badge-warning', label: 'Pending', details: 'Awaiting Approval' };
  if (status === 'suspended') return { cls: 'badge-danger', label: 'Suspended', details: 'Login Disabled' };
  return { cls: 'badge-muted', label: status || 'Unknown', details: '' };
}

function persistStaff(successMsg, errorMsg) {
  const staffObj = {};
  staffList.forEach(item => { staffObj[item.id] = item; });
  setFirebaseData('staff', staffObj, ok => {
    if (ok) showToast(successMsg, 'success');
    else showToast(errorMsg, 'error');
  });
}

document.addEventListener('DOMContentLoaded', () => {
  createSidebar('staff');
  setHeaderDate();
  
  // Load staff from Firebase
  loadFirebaseData('staff', MOCK.staff, () => {
    const allStaff = window.DATA.staff || MOCK.staff;
    staffList = Array.isArray(allStaff) ? allStaff : Object.values(allStaff || {});
    renderKPIs();
    renderStaff();

    // Realtime updates for staff
    watchFirebaseData('staff', data => {
      const updated = data || MOCK.staff;
      staffList = Array.isArray(updated) ? updated : Object.values(updated || {});
      renderKPIs();
      renderStaff();
    });
  });
});

// ── KPIs ──────────────────────────────────────
function renderKPIs() {
  document.getElementById('kpi-approved').textContent  = staffList.filter(s=>s.status==='approved').length;
  document.getElementById('kpi-pending').textContent   = staffList.filter(s=>s.status==='pending').length;
  document.getElementById('kpi-suspended').textContent = staffList.filter(s=>s.status==='suspended').length;
}

// ── Tab ────────────────────────────────────────
function setTab(tab) {
  activeTab = tab;
  document.querySelectorAll('#staff-tabs .tab-btn').forEach((b,i) => {
    b.classList.toggle('active', ['all','pending','approved','suspended'][i] === tab);
  });
  renderStaff();
}

// ── Render Table ──────────────────────────────
function renderStaff() {
  const search = document.getElementById('staff-search').value.toLowerCase();
  const filtered = staffList.filter(s => {
    const matchTab = activeTab === 'all' || s.status === activeTab;
    const fullName = String(s.fullName || '').toLowerCase();
    const email = String(s.email || '').toLowerCase();
    const phone = String(s.phone || '');
    const matchSearch = fullName.includes(search) || email.includes(search) || phone.includes(search);
    return matchTab && matchSearch;
  });

  const tbody = document.getElementById('staff-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-icon">👤</div><div class="empty-title">No staff found</div></div></td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(s => {
    const st = getStatusUi(s.status);
    const fullName = String(s.fullName || '').trim();
    let initials = fullName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    if (!initials) initials = fullName.slice(0, 2).toUpperCase() || 'NA';

    const safeName = escapeHtml(s.fullName);
    const safeId = escapeHtml(s.id);
    const safeEmail = escapeHtml(s.email);
    const safePhone = escapeHtml(s.phone);
    const safeRole = escapeHtml(s.role);
    const safeDate = escapeHtml(formatDate(s.joinDate));

    let actions = '';
    if (s.status === 'pending') {
      actions = `
        <div class="action-group">
          <button class="btn btn-ghost btn-sm" onclick="viewStaff('${s.id}')"><i class="fas fa-eye"></i></button>
          <button class="btn btn-success btn-sm" onclick="approveStaff('${s.id}')"><i class="fas fa-check"></i> Approve</button>
          <button class="btn btn-danger btn-sm" onclick="removeStaff('${s.id}')"><i class="fas fa-trash"></i></button>
        </div>`;
    } else if (s.status === 'approved') {
      actions = `
        <div class="action-group">
          <button class="btn btn-ghost btn-sm" onclick="viewStaff('${s.id}')"><i class="fas fa-eye"></i></button>
          <button class="btn btn-secondary btn-sm" onclick="generateTempForStaff('${s.id}')"><i class="fas fa-key"></i> Temp PW</button>
          <button class="btn btn-danger btn-sm" onclick="suspendStaff('${s.id}')"><i class="fas fa-ban"></i> Suspend</button>
        </div>`;
    } else if (s.status === 'suspended') {
      actions = `
        <div class="action-group">
          <button class="btn btn-secondary btn-sm" onclick="generateTempForStaff('${s.id}')"><i class="fas fa-key"></i> Temp PW</button>
          <button class="btn btn-success btn-sm" onclick="reactivateStaff('${s.id}')"><i class="fas fa-redo"></i> Reactivate</button>
          <button class="btn btn-danger btn-sm" onclick="removeStaff('${s.id}')"><i class="fas fa-trash"></i></button>
        </div>`;
    }

    return `
      <tr class="${s.status === 'pending' ? 'pending-highlight' : ''}">
        <td>
          <div style="display:flex;align-items:center;gap:10px;">
            <div class="staff-avatar">${initials}</div>
            <div>
              <div style="font-weight:700;color:var(--text-primary);">${safeName}</div>
              <div style="font-size:0.72rem;color:var(--text-muted);">${safeId}</div>
            </div>
          </div>
        </td>
        <td style="font-size:0.82rem;">${safeEmail}</td>
        <td style="font-size:0.82rem;">${safePhone}</td>
        <td><span class="badge badge-muted">${safeRole}</span></td>
        <td style="font-size:0.82rem;">${safeDate}</td>
        <td><span class="badge ${st.cls}">${st.label}</span></td>
        <td>${actions}</td>
      </tr>`;
  }).join('');
}

// ── Generate Temporary Password (calls Cloud Function) ─────────────────
async function generateTempForStaff(staffId) {
  const s = staffList.find(x=>x.id===staffId);
  if (!s) return;
  if (!confirm(`Generate a temporary password for ${s.fullName} and send via email to ${s.email}?`)) return;

  try {
    if (!window.firebaseServices || !window.firebaseServices.auth) {
      showToast('Firebase not initialized.', 'error');
      return;
    }
    const user = window.firebaseServices.auth.currentUser || window.firebaseCurrentUser;
    if (!user) {
      showToast('You must be signed in as an admin to perform this action.', 'error');
      return;
    }
    // Verify admin custom claim on token
    const idTokenResult = await user.getIdTokenResult(true).catch(() => null);
    if (!idTokenResult || !idTokenResult.claims || !idTokenResult.claims.admin) {
      showToast('Permission denied: admin privileges required.', 'error');
      return;
    }

    if (window.firebase && window.firebase.functions) {
      const fn = window.firebase.functions();
      const callable = fn.httpsCallable('generateTempPassword');
      const res = await callable({ staffId });
      showToast(`Temporary password generated and emailed to ${s.email}.`, 'success');
      // Update local record to reflect flag
      s.temp_password_flag = true;
      persistStaff('Temp password created and sent.', 'Failed to persist temp flag locally.');
      renderKPIs(); renderStaff();
    } else {
      showToast('Firebase Functions SDK not available.', 'error');
    }
  } catch (err) {
    console.error('Temp password generation failed:', err);
    const msg = (err && err.message) ? err.message : 'Failed to generate/send temporary password.';
    showToast(msg, 'error');
  }
}

// ── Actions ────────────────────────────────────
function approveStaff(id) {
  const s = staffList.find(x=>x.id===id);
  if (!s) return;
  s.status = 'approved';
  persistStaff(`${s.fullName} approved. They can now log in as staff.`, 'Failed to update staff status.');
  renderKPIs(); renderStaff();
}

function suspendStaff(id) {
  const s = staffList.find(x=>x.id===id);
  if (!s) return;
  if (!confirm(`Suspend ${s.fullName}? They will lose login access.`)) return;
  s.status = 'suspended';
  persistStaff(`${s.fullName} has been suspended.`, 'Failed to update staff status.');
  renderKPIs(); renderStaff();
}

function reactivateStaff(id) {
  const s = staffList.find(x=>x.id===id);
  if (!s) return;
  s.status = 'approved';
  persistStaff(`${s.fullName} reactivated successfully.`, 'Failed to update staff status.');
  renderKPIs(); renderStaff();
}

function removeStaff(id) {
  const s = staffList.find(x=>x.id===id);
  if (!s) return;
  if (!confirm(`Remove ${s.fullName} permanently?`)) return;
  staffList = staffList.filter(x=>x.id!==id);
  persistStaff(`${s.fullName} removed.`, 'Failed to remove staff.');
  renderKPIs(); renderStaff();
}

function viewStaff(id) {
  const s = staffList.find(x=>x.id===id);
  if (!s) return;
  const st = getStatusUi(s.status);

  const safeName = escapeHtml(s.fullName);
  const safeRole = escapeHtml(s.role);
  const safeEmail = escapeHtml(s.email);
  const safePhone = escapeHtml(s.phone);
  const safeId = escapeHtml(s.id);
  const safeDate = escapeHtml(formatDate(s.joinDate));

  document.getElementById('view-staff-body').innerHTML = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
      <div class="form-group"><label class="form-label">Full Name</label><div class="form-input" style="cursor:default;">${safeName}</div></div>
      <div class="form-group"><label class="form-label">Role</label><div class="form-input" style="cursor:default;">${safeRole}</div></div>
      <div class="form-group"><label class="form-label">Email</label><div class="form-input" style="cursor:default;">${safeEmail}</div></div>
      <div class="form-group"><label class="form-label">Phone</label><div class="form-input" style="cursor:default;">${safePhone}</div></div>
      <div class="form-group"><label class="form-label">Staff ID</label><div class="form-input" style="cursor:default;font-family:monospace;">${safeId}</div></div>
      <div class="form-group"><label class="form-label">Join Date</label><div class="form-input" style="cursor:default;">${safeDate}</div></div>
    </div>
    <div style="margin-top:4px;">
      <label class="form-label">Status</label>
      <div style="margin-top:6px;"><span class="badge ${st.cls}" style="font-size:0.82rem;padding:5px 14px;">${st.label}${st.details ? ` - ${st.details}` : ''}</span></div>
    </div>`;
  openModal('view-staff-modal');
}

// ── Add Staff ─────────────────────────────────
function openAddStaff() {
  ['sf-name','sf-role','sf-email','sf-phone','sf-password'].forEach(id => {
    const el = document.getElementById(id); if(el) el.value = '';
  });
  openModal('add-staff-modal');
}

function saveStaff() {
  const fullName = document.getElementById('sf-name').value.trim();
  const role     = document.getElementById('sf-role').value;
  const email    = document.getElementById('sf-email').value.trim().toLowerCase();
  const phone    = document.getElementById('sf-phone').value.trim();
  const password = document.getElementById('sf-password').value;

  if (!fullName || !role || !email || !phone || !password) {
    showToast('Please fill in all required fields.', 'error'); return;
  }

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (!emailOk) {
    showToast('Please enter a valid email address.', 'error'); return;
  }

  const phoneDigits = phone.replace(/\D/g, '');
  if (phoneDigits.length < 9 || phoneDigits.length > 12) {
    showToast('Please enter a valid phone number.', 'error'); return;
  }

  if (password.length < 8) {
    showToast('Temporary password must be at least 8 characters.', 'error'); return;
  }

  const duplicateEmail = staffList.some(s => String(s.email || '').toLowerCase() === email);
  if (duplicateEmail) {
    showToast('This email is already used by another staff account.', 'error'); return;
  }

  const newId = buildNextStaffId();
  staffList.push({ id: newId, fullName, email, phone, role, status: 'pending', joinDate: new Date().toISOString().slice(0,10) });
  persistStaff(`${fullName} added as pending staff. Approve to enable login.`, 'Failed to add staff.');
  closeModal('add-staff-modal');
  renderKPIs(); renderStaff();
}
