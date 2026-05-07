// ── M Coffee Admin — Staff Management JS ──

let staffList = [];
let activeTab = 'all';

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
    const matchSearch = s.fullName.toLowerCase().includes(search) || s.email.toLowerCase().includes(search) || s.phone.includes(search);
    return matchTab && matchSearch;
  });

  const statusMap = {
    approved:  { cls:'badge-success', label:'Active'    },
    pending:   { cls:'badge-warning', label:'Pending'   },
    suspended: { cls:'badge-danger',  label:'Suspended' }
  };

  const tbody = document.getElementById('staff-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-icon">👤</div><div class="empty-title">No staff found</div></div></td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(s => {
    const st = statusMap[s.status] || { cls:'badge-muted', label:s.status };
    const initials = s.fullName.split(' ').filter(w=>w.length>2).slice(0,2).map(w=>w[0]).join('');

    let actions = '';
    if (s.status === 'pending') {
      actions = `
        <div class="action-group">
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
              <div style="font-weight:700;color:var(--text-primary);">${s.fullName}</div>
              <div style="font-size:0.72rem;color:var(--text-muted);">${s.id}</div>
            </div>
          </div>
        </td>
        <td style="font-size:0.82rem;">${s.email}</td>
        <td style="font-size:0.82rem;">${s.phone}</td>
        <td><span class="badge badge-muted">${s.role}</span></td>
        <td style="font-size:0.82rem;">${formatDate(s.joinDate)}</td>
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
  document.getElementById('view-staff-body').innerHTML = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
      <div class="form-group"><label class="form-label">Full Name</label><div class="form-input" style="cursor:default;">${s.fullName}</div></div>
      <div class="form-group"><label class="form-label">Role</label><div class="form-input" style="cursor:default;">${s.role}</div></div>
      <div class="form-group"><label class="form-label">Email</label><div class="form-input" style="cursor:default;">${s.email}</div></div>
      <div class="form-group"><label class="form-label">Phone</label><div class="form-input" style="cursor:default;">${s.phone}</div></div>
      <div class="form-group"><label class="form-label">Staff ID</label><div class="form-input" style="cursor:default;font-family:monospace;">${s.id}</div></div>
      <div class="form-group"><label class="form-label">Join Date</label><div class="form-input" style="cursor:default;">${formatDate(s.joinDate)}</div></div>
    </div>
    <div style="margin-top:4px;">
      <label class="form-label">Status</label>
      <div style="margin-top:6px;"><span class="badge badge-success" style="font-size:0.82rem;padding:5px 14px;">Active — Login Enabled</span></div>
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
  const email    = document.getElementById('sf-email').value.trim();
  const phone    = document.getElementById('sf-phone').value.trim();
  const password = document.getElementById('sf-password').value;

  if (!fullName || !role || !email || !phone || !password) {
    showToast('Please fill in all required fields.', 'error'); return;
  }
  const newId = 'ST' + String(staffList.length + 1).padStart(3, '0');
  staffList.push({ id: newId, fullName, email, phone, role, status: 'pending', joinDate: new Date().toISOString().slice(0,10) });
  persistStaff(`${fullName} added as pending staff. Approve to enable login.`, 'Failed to add staff.');
  closeModal('add-staff-modal');
  renderKPIs(); renderStaff();
}
