// =========================================================
// BULK APPROVAL — reads from localStorage & triggers Twilio
// =========================================================

let bulkRequests = [];
let activeTab = 'pending_approval';
let pendingApproveId = null;
let pendingRejectId = null;

const STORAGE_KEY = 'bulk_order_requests';
function getAdminApiBaseUrl() {
  const configured = document.querySelector('meta[name="admin-api-base-url"]')?.content?.trim();
  if (configured) return configured.replace(/\\/$/, '');
  if (window.location?.origin && window.location.origin !== 'null' && !window.location.origin.startsWith('file:')) {
    return window.location.origin.replace(/\\/$/, '');
  }
  return 'http://127.0.0.1:8787';
}

async function sendWhatsAppNotification(payload) {
  if (!window.supabaseClient?.auth) {
    throw new Error('Supabase authentication is unavailable. Please reload the admin page.');
  }

  const { data: sessionData, error: sessionError } = await window.supabaseClient.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (sessionError || !accessToken) {
    throw new Error('Your admin session is missing or expired. Please sign in again.');
  }

  const response = await fetch(`${getAdminApiBaseUrl()}/admin-api/send-whatsapp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`
    },
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || 'WhatsApp notification failed');
  return data;
}

/* =========================================================
   LOAD / SAVE
========================================================= */

function loadBulkRequests() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    bulkRequests = Array.isArray(raw) ? raw : [];
  } catch {
    bulkRequests = [];
  }
}

function saveBulkRequests() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(bulkRequests));
}

/* =========================================================
   FORMATTERS
========================================================= */

function formatRM(value) {
  return `RM ${Number(value || 0).toFixed(2)}`;
}

function formatPickupDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-MY', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

function formatPickupTime(timeStr) {
  if (!timeStr) return '—';
  const [h, m] = String(timeStr).split(':');
  if (!h) return timeStr;
  const hour = Number(h);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h12).padStart(2, '0')}:${m} ${suffix}`;
}

/* =========================================================
   STATS
========================================================= */

function renderStats() {
  const pending = bulkRequests.filter(r => r.status === 'pending_approval').length;
  const approved = bulkRequests.filter(r => r.status === 'approved').length;
  const rejected = bulkRequests.filter(r => r.status === 'rejected').length;

  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  set('stat-pending', pending);
  set('stat-approved', approved);
  set('stat-rejected', rejected);
}

/* =========================================================
   RENDER CARDS
========================================================= */

function renderRequests() {
  const container = document.getElementById('bulk-requests-list');
  if (!container) return;

  const filtered = activeTab === 'all'
    ? bulkRequests
    : bulkRequests.filter(r => r.status === activeTab);

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="bulk-empty">
        <i class="fas fa-inbox"></i>
        <div class="bulk-empty-title">No requests found</div>
        <div class="bulk-empty-desc">
          ${activeTab === 'all'
            ? 'No bulk order requests submitted yet.'
            : `No ${activeTab.replace('_', ' ')} requests.`}
        </div>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(req => {
    const itemsHTML = (req.items || []).map(item => `
      <div class="bulk-item-line">
        <span>
          <span class="bulk-item-qty">${item.quantity}×</span>
          ${escapeHtml(item.name)}
        </span>
        <span>${formatRM(item.price * item.quantity)}</span>
      </div>
    `).join('');

    const isPending = req.status === 'pending_approval';

    const actionsHTML = isPending ? `
      <div class="bulk-card-actions">
        <button class="btn btn-danger" onclick="openReject('${escapeAttr(req.request_number || req.id)}')">
          <i class="fas fa-times"></i> Reject
        </button>
        <button class="btn btn-success" onclick="openApprove('${escapeAttr(req.request_number || req.id)}')">
          <i class="fas fa-check"></i> Approve
        </button>
      </div>
    ` : `
      <div class="bulk-status-banner ${req.status}">
        ${req.status === 'approved' ? 'APPROVED' : 'REJECTED'}
      </div>
      ${req.rejection_reason
        ? `<div class="bulk-reject-reason">Reason: ${escapeHtml(req.rejection_reason)}</div>`
        : ''}
    `;

    return `
      <div class="bulk-card">

        <div class="bulk-card-header">
          <div class="bulk-card-header-left">
            <span class="bulk-card-label">Customer</span>
            <span class="bulk-card-name">${escapeHtml(req.customer_name || '—')}</span>
            <span class="bulk-card-ref">${escapeHtml(req.request_number || req.id || '—')}</span>
          </div>
          <div class="bulk-card-header-right">
            <span class="bulk-card-label">Pickup</span>
            <span class="bulk-card-pickup">${formatPickupDate(req.pickup_date)}</span>
            <span class="bulk-card-pickup-time">${formatPickupTime(req.pickup_time)}</span>
          </div>
        </div>

        <div class="bulk-card-items">
          ${itemsHTML || '<div class="bulk-item-line">No items</div>'}
        </div>

        <div class="bulk-card-total">
          <span>Estimated Total</span>
          <span>${formatRM(req.estimated_total)}</span>
        </div>

        ${actionsHTML}

      </div>
    `;
  }).join('');
}

/* =========================================================
   HELPERS
========================================================= */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
  return String(value ?? '').replace(/'/g, "\\'");
}

/* =========================================================
   APPROVE + TWILIO WHATSAPP
========================================================= */

function openApprove(ref) {
  pendingApproveId = ref;
  const el = document.getElementById('approve-ref');
  if (el) el.textContent = ref;
  openModal('approve-modal');
}

async function confirmApprove() {
  if (!pendingApproveId) return;

  const req = bulkRequests.find(
    r => (r.request_number || r.id) === pendingApproveId
  );

  if (!req) return;

  req.status = 'approved';
  req.reviewed_at = new Date().toISOString();
  saveBulkRequests();
  
  closeModal('approve-modal');
  showToast(`Request ${pendingApproveId} approved. Sending WhatsApp...`, 'success');
  
  renderStats();
  renderRequests();

  const payload = {
    phone: req.customer_phone,
    notification_type: 'bulk_approved',
    reference: req.request_number || req.id,
    pickup_date: req.pickup_date,
    customer_name: req.customer_name
  };

  try {
    await sendWhatsAppNotification(payload);
    showToast(`WhatsApp notification accepted by Twilio for ${req.customer_name}.`, 'success');
  } catch (err) {
    console.error('Twilio error:', err);
    showToast(`Approved, but WhatsApp failed to send.`, 'error');
  }

  pendingApproveId = null;
}

/* =========================================================
   REJECT + TWILIO WHATSAPP
========================================================= */

function openReject(ref) {
  pendingRejectId = ref;
  const el = document.getElementById('reject-ref');
  if (el) el.textContent = ref;
  const reasonEl = document.getElementById('reject-reason');
  if (reasonEl) reasonEl.value = '';
  openModal('reject-modal');
}

async function confirmReject() {
  if (!pendingRejectId) return;

  const reasonEl = document.getElementById('reject-reason');
  const reason = (reasonEl?.value || '').trim() || 'No reason provided.';

  const req = bulkRequests.find(
    r => (r.request_number || r.id) === pendingRejectId
  );

  if (!req) return;

  req.status = 'rejected';
  req.rejection_reason = reason;
  req.reviewed_at = new Date().toISOString();
  saveBulkRequests();

  closeModal('reject-modal');
  showToast(`Request ${pendingRejectId} rejected. Sending WhatsApp...`, 'error');

  renderStats();
  renderRequests();

  const payload = {
    phone: req.customer_phone,
    notification_type: 'bulk_rejected',
    reference: req.request_number || req.id,
    pickup_date: req.pickup_date,
    reason,
    customer_name: req.customer_name
  };

  try {
    await sendWhatsAppNotification(payload);
    showToast(`WhatsApp notification accepted by Twilio for ${req.customer_name}.`, 'success');
  } catch (err) {
    console.error('Twilio error:', err);
    showToast(`Rejected, but WhatsApp failed to send.`, 'error');
  }

  pendingRejectId = null;
}

/* =========================================================
   TABS
========================================================= */

function setupTabs() {
  const tabs = document.querySelectorAll('#bulk-tabs .tab-btn');
  tabs.forEach(btn => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab || 'all';
      tabs.forEach(t => t.classList.remove('active'));
      btn.classList.add('active');
      renderRequests();
    });
  });
}

/* =========================================================
   INIT
========================================================= */

document.addEventListener('DOMContentLoaded', () => {
  createSidebar('bulk-approvals');
  setHeaderDate();

  loadBulkRequests();
  setupTabs();
  renderStats();
  renderRequests();
});