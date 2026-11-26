// ADMIN BULK APPROVAL — Supabase-backed. This page remains admin-only.
let bulkRequests = [];
let activeTab = 'pending_approval';
let pendingApproveId = null;
let pendingRejectId = null;

function getAdminApiBaseUrl() {
  const configured = document.querySelector('meta[name="admin-api-base-url"]')?.content?.trim();
  if (configured) return configured.replace(/\/$/, '');
  if (window.location?.origin && window.location.origin !== 'null' && !window.location.origin.startsWith('file:')) {
    if (['localhost', '127.0.0.1'].includes(window.location.hostname)) return 'http://127.0.0.1:8787';
    return window.location.origin.replace(/\/$/, '');
  }
  throw new Error('Admin API base URL is not configured for this deployment.');
}

async function sendWhatsAppNotification(payload) {
  if (!window.supabaseClient?.auth) throw new Error('Supabase authentication is unavailable.');
  const { data: sessionData, error: sessionError } = await window.supabaseClient.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (sessionError || !accessToken) throw new Error('Your admin session is missing or expired.');
  const response = await fetch(`${getAdminApiBaseUrl()}/admin-api/send-whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}` },
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || 'WhatsApp notification failed');
  return data;
}

async function loadBulkRequests() {
  if (!window.supabaseClient) throw new Error('Supabase client is unavailable.');
  if (window.supabaseAuthReady) await window.supabaseAuthReady;
  if (typeof requireActiveAdmin === 'function') {
    const employee = await requireActiveAdmin();
    if (!employee) throw new Error('An active Owner or Administrator account is required to review bulk orders.');
  } else {
    const role = String(window.currentUser?.role || '').toLowerCase();
    if (!window.supabaseAuthenticated || !['admin', 'owner'].includes(role)) {
      throw new Error('An authenticated Owner or Administrator account is required to review bulk orders.');
    }
  }
  const { data, error } = await window.supabaseClient.rpc('admin_list_bulk_orders', { p_status: 'all' });
  if (error) throw error;
  bulkRequests = Array.isArray(data) ? data : [];
  renderStats();
  renderRequests();
}

function formatRM(value) { return `RM ${Number(value || 0).toFixed(2)}`; }

function formatPickupDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatPickupTime(timeStr) {
  if (!timeStr) return '—';
  const [h, m] = String(timeStr).split(':');
  const hour = Number(h);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return `${String(hour % 12 || 12).padStart(2, '0')}:${m || '00'} ${suffix}`;
}

function renderStats() {
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  set('stat-pending', bulkRequests.filter(r => r.status === 'pending_approval').length);
  set('stat-approved', bulkRequests.filter(r => r.status === 'approved').length);
  set('stat-rejected', bulkRequests.filter(r => r.status === 'rejected').length);
}

function renderRequests() {
  const container = document.getElementById('bulk-requests-list');
  if (!container) return;
  const filtered = activeTab === 'all' ? bulkRequests : bulkRequests.filter(r => r.status === activeTab);
  if (!filtered.length) {
    container.innerHTML = `
      <div class="bulk-empty">
        <i class="fas fa-inbox"></i>
        <div class="bulk-empty-title">No requests found</div>
        <div class="bulk-empty-desc">${activeTab === 'all' ? 'No bulk order requests submitted yet.' : `No ${activeTab.replace('_', ' ')} requests.`}</div>
      </div>`;
    return;
  }

  container.innerHTML = filtered.map(req => {
    const itemsHTML = (Array.isArray(req.items) ? req.items : []).map(item => `
      <div class="bulk-item-line">
        <span><span class="bulk-item-qty">${Number(item.quantity) || 0}×</span> ${escapeHtml(item.name)}</span>
        <span>${formatRM((Number(item.price) || 0) * (Number(item.quantity) || 0))}</span>
      </div>`).join('');
    const isPending = req.status === 'pending_approval';
    const actionsHTML = isPending ? `
      <div class="bulk-card-actions">
        <button class="btn btn-danger" onclick="openReject('${escapeAttr(req.request_number)}')"><i class="fas fa-times"></i> Reject</button>
        <button class="btn btn-success" onclick="openApprove('${escapeAttr(req.request_number)}')"><i class="fas fa-check"></i> Approve</button>
      </div>` : `
      <div class="bulk-status-banner ${escapeAttr(req.status)}">${req.status === 'approved' ? 'APPROVED' : 'REJECTED'}</div>
      ${req.rejection_reason ? `<div class="bulk-reject-reason">Reason: ${escapeHtml(req.rejection_reason)}</div>` : ''}
      ${req.whatsapp_status === 'failed' ? `<div class="bulk-reject-reason">WhatsApp notification failed: ${escapeHtml(req.whatsapp_error || 'Unknown error')}</div><button class="btn btn-secondary" onclick="retryWhatsApp('${escapeAttr(req.request_number)}')">Retry WhatsApp</button>` : req.whatsapp_status === 'sent' ? '<div class="bulk-item-line">WhatsApp notification sent</div>' : ''}`;

    return `
      <div class="bulk-card">
        <div class="bulk-card-header">
          <div class="bulk-card-header-left">
            <span class="bulk-card-label">Customer</span>
            <span class="bulk-card-name">${escapeHtml(req.customer_name || '—')}</span>
            <span class="bulk-card-ref">${escapeHtml(req.request_number || '—')}</span>
            <span class="bulk-card-label">${escapeHtml(req.customer_email || '')} · ${escapeHtml(req.customer_phone || '')}</span>
          </div>
          <div class="bulk-card-header-right">
            <span class="bulk-card-label">Pickup</span>
            <span class="bulk-card-pickup">${formatPickupDate(req.pickup_date)}</span>
            <span class="bulk-card-pickup-time">${formatPickupTime(req.pickup_time)}</span>
          </div>
        </div>
        <div class="bulk-card-items">${itemsHTML || '<div class="bulk-item-line">No items</div>'}</div>
        <div class="bulk-card-total"><span>Estimated Total · ${Number(req.total_cups) || 0} cups</span><span>${formatRM(req.estimated_total)}</span></div>
        ${actionsHTML}
      </div>`;
  }).join('');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function escapeAttr(value) { return escapeHtml(value); }

function openApprove(ref) {
  pendingApproveId = ref;
  const el = document.getElementById('approve-ref');
  if (el) el.textContent = ref;
  openModal('approve-modal');
}

async function confirmApprove() {
  if (!pendingApproveId) return;
  const request = bulkRequests.find(r => r.request_number === pendingApproveId);
  if (!request) return;
  const ref = pendingApproveId;
  try {
    const { error } = await window.supabaseClient.rpc('admin_review_bulk_order', {
      p_request_number: ref, p_decision: 'approved', p_rejection_reason: null
    });
    if (error) throw error;
    closeModal('approve-modal');
    pendingApproveId = null;
    await loadBulkRequests();
    showToast(`Request ${ref} approved.`, 'success');
    try {
      await sendWhatsAppNotification({
        phone: request.customer_phone, notification_type: 'bulk_approved',
        reference: ref, pickup_date: request.pickup_date, customer_name: request.customer_name
      });
      showToast(`WhatsApp notification accepted for ${request.customer_name}.`, 'success');
    } catch (notifyError) {
      console.error('[Bulk Approval] WhatsApp notification failed:', notifyError);
      showToast('Request approved, but WhatsApp notification failed. You can retry it from the request card.', 'error');
      await loadBulkRequests().catch(refreshError => console.error('[Bulk Approval] Refresh after notification failure:', refreshError));
    }
  } catch (error) {
    console.error('[Bulk Approval] Approve failed:', error);
    showToast(error.message || 'Could not approve this request.', 'error');
  }
}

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
  const request = bulkRequests.find(r => r.request_number === pendingRejectId);
  if (!request) return;
  const reason = (document.getElementById('reject-reason')?.value || '').trim();
  if (!reason) {
    showToast('Please provide a rejection reason.', 'error');
    return;
  }
  const ref = pendingRejectId;
  try {
    const { error } = await window.supabaseClient.rpc('admin_review_bulk_order', {
      p_request_number: ref, p_decision: 'rejected', p_rejection_reason: reason
    });
    if (error) throw error;
    closeModal('reject-modal');
    pendingRejectId = null;
    await loadBulkRequests();
    showToast(`Request ${ref} rejected.`, 'success');
    try {
      await sendWhatsAppNotification({
        phone: request.customer_phone, notification_type: 'bulk_rejected',
        reference: ref, pickup_date: request.pickup_date, reason, customer_name: request.customer_name
      });
      showToast(`WhatsApp notification accepted for ${request.customer_name}.`, 'success');
    } catch (notifyError) {
      console.error('[Bulk Approval] WhatsApp notification failed:', notifyError);
      showToast('Request rejected, but WhatsApp notification failed. You can retry it from the request card.', 'error');
      await loadBulkRequests().catch(refreshError => console.error('[Bulk Approval] Refresh after notification failure:', refreshError));
    }
  } catch (error) {
    console.error('[Bulk Approval] Reject failed:', error);
    showToast(error.message || 'Could not reject this request.', 'error');
  }
}


async function retryWhatsApp(ref) {
  const request = bulkRequests.find(item => item.request_number === ref);
  if (!request || !['approved','rejected'].includes(request.status)) return;
  try {
    await sendWhatsAppNotification({
      reference: ref,
      notification_type: request.status === 'approved' ? 'bulk_approved' : 'bulk_rejected',
      reason: request.rejection_reason || '',
      pickup_date: request.pickup_date,
      customer_name: request.customer_name,
      phone: request.customer_phone || request.phone || ''
    });
    showToast('WhatsApp notification sent.', 'success');
  } catch (error) {
    console.error('[Bulk Approval] WhatsApp retry failed:', error);
    showToast(error.message || 'WhatsApp retry failed.', 'error');
  }
  await loadBulkRequests();
}

function setupTabs() {
  const tabs = document.querySelectorAll('#bulk-tabs .tab-btn');
  tabs.forEach(btn => btn.addEventListener('click', () => {
    activeTab = btn.dataset.tab || 'all';
    tabs.forEach(tab => tab.classList.remove('active'));
    btn.classList.add('active');
    renderRequests();
  }));
}

document.addEventListener('DOMContentLoaded', async () => {
  createSidebar('bulk-approvals');
  setHeaderDate();
  setupTabs();
  try {
    await loadBulkRequests();
  } catch (error) {
    console.error('[Bulk Approval] Initial load failed:', error);
    const container = document.getElementById('bulk-requests-list');
    if (container) container.innerHTML = `<div class="bulk-empty"><div class="bulk-empty-title">Unable to load requests</div><div class="bulk-empty-desc">${escapeHtml(error.message || 'Please sign in with an admin account and refresh.')}</div></div>`;
  }

  // Keep this admin review list in sync with customer submissions from other sessions.
  window.setInterval(() => {
    if (!document.hidden) loadBulkRequests().catch(error => console.error('[Bulk Approval] Refresh failed:', error));
  }, 15000);
  window.addEventListener('focus', () => {
    loadBulkRequests().catch(error => console.error('[Bulk Approval] Focus refresh failed:', error));
  });
});
