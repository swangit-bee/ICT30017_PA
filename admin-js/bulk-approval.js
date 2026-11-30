// ADMIN BULK APPROVAL — Supabase-backed. This page remains admin-only.
let bulkRequests = [];
let activeTab = 'all';
let bulkSearchTerm = '';
let bulkDateFilter = 'all';
let bulkCurrentPage = 1;
const bulkPageSize = 12;
let pendingApproveId = null;
let pendingRejectId = null;

function getAdminApiBaseUrl() {
  if (typeof window.getMcoffeeAdminApiBaseUrl !== 'function') {
    throw new Error('Shared Admin API configuration is not loaded.');
  }
  return window.getMcoffeeAdminApiBaseUrl();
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

function getBulkDateKey(value) {
  if (!value) return '';
  const text = String(value);
  const match = text.match(/^\\d{4}-\\d{2}-\\d{2}/);
  if (match) return match[0];
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuching', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const fields = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function getTodayKey() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuching', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const fields = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function shiftBulkDate(dateKey, days) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function getFilteredBulkRequests() {
  const today = getTodayKey();
  const tomorrow = shiftBulkDate(today, 1);
  const nextWeek = shiftBulkDate(today, 7);
  const term = bulkSearchTerm.trim().toLowerCase();

  return bulkRequests.filter(request => {
    if (activeTab !== 'all' && request.status !== activeTab) return false;
    if (term) {
      const itemText = (Array.isArray(request.items) ? request.items : []).map(item => item.name || '').join(' ');
      const haystack = [
        request.request_number, request.customer_name, request.customer_email,
        request.customer_phone, request.queue_number, itemText
      ].join(' ').toLowerCase();
      if (!haystack.includes(term)) return false;
    }
    if (bulkDateFilter !== 'all') {
      const pickupDate = getBulkDateKey(request.pickup_date);
      if (!pickupDate) return false;
      if (bulkDateFilter === 'today' && pickupDate !== today) return false;
      if (bulkDateFilter === 'tomorrow' && pickupDate !== tomorrow) return false;
      if (bulkDateFilter === 'next7' && (pickupDate < today || pickupDate > nextWeek)) return false;
    }
    return true;
  });
}

function renderStats() {
  const counts = {
    all: bulkRequests.length,
    pending_approval: bulkRequests.filter(request => request.status === 'pending_approval').length,
    approved: bulkRequests.filter(request => request.status === 'approved').length,
    rejected: bulkRequests.filter(request => request.status === 'rejected').length
  };
  Object.entries({ 'stat-all': counts.all, 'stat-pending': counts.pending_approval, 'stat-approved': counts.approved, 'stat-rejected': counts.rejected }).forEach(([id, value]) => {
    const element = document.getElementById(id);
    if (element) element.textContent = String(value);
  });
  document.querySelectorAll('.bulk-kpi-card').forEach(card => {
    const active = card.dataset.status === activeTab;
    card.classList.toggle('active', active);
    card.setAttribute('aria-pressed', String(active));
  });
}

function renderRequests() {
  const container = document.getElementById('bulk-requests-list');
  if (!container) return;
  const filtered = getFilteredBulkRequests();
  const totalPages = Math.ceil(filtered.length / bulkPageSize);
  if (totalPages > 0 && bulkCurrentPage > totalPages) bulkCurrentPage = totalPages;
  if (totalPages === 0) bulkCurrentPage = 1;
  const startIndex = (bulkCurrentPage - 1) * bulkPageSize;
  const pageRequests = filtered.slice(startIndex, startIndex + bulkPageSize);
  const meta = document.getElementById('bulk-results-meta');
  if (meta) meta.textContent = `Showing ${filtered.length} matching bulk ${filtered.length === 1 ? 'request' : 'requests'}`;

  if (!filtered.length) {
    const hasFilters = Boolean(bulkSearchTerm || bulkDateFilter !== 'all' || activeTab !== 'all');
    container.innerHTML = `
      <div class="bulk-empty">
        <i class="fas fa-inbox"></i>
        <div class="bulk-empty-title">${hasFilters ? 'No matching bulk requests' : 'No bulk requests yet'}</div>
        <div class="bulk-empty-desc">${hasFilters ? 'Try changing your search or pickup-date filter.' : 'New bulk order requests will appear here.'}</div>
      </div>`;
    return;
  }

  container.innerHTML = pageRequests.map(req => {
    const itemsHTML = (Array.isArray(req.items) ? req.items : []).map(item => `
      <div class="bulk-item-line">
        <span><span class="bulk-item-qty">${Number(item.quantity) || 0}×</span> ${escapeHtml(item.name)}</span>
        <span>${formatRM((Number(item.price) || 0) * (Number(item.quantity) || 0))}</span>
      </div>`).join('');
    const isPending = req.status === 'pending_approval';
    const statusLabel = req.status === 'pending_approval' ? 'Pending' : req.status === 'approved' ? 'Approved' : 'Rejected';
    const statusHTML = `<span class="bulk-card-status ${escapeAttr(req.status)}">${statusLabel}</span>`;
    const actionsHTML = isPending ? `
      <div class="bulk-card-footer">
        <button class="btn btn-danger btn-sm" onclick="openReject('${escapeAttr(req.request_number)}')"><i class="fas fa-times"></i> Reject</button>
        <button class="btn btn-success btn-sm" onclick="openApprove('${escapeAttr(req.request_number)}')"><i class="fas fa-check"></i> Approve</button>
      </div>` : `
      <div class="bulk-card-body">
        ${req.rejection_reason ? `<div class="bulk-reject-reason">Reason: ${escapeHtml(req.rejection_reason)}</div>` : ''}
        ${req.whatsapp_status === 'failed' ? `<div class="bulk-notification-note">WhatsApp notification failed: ${escapeHtml(req.whatsapp_error || 'Unknown error')}</div><button class="btn btn-secondary btn-sm" style="margin-top:8px" onclick="retryWhatsApp('${escapeAttr(req.request_number)}')"><i class="fas fa-rotate-right"></i> Retry WhatsApp</button>` : req.whatsapp_status === 'sent' ? '<div class="bulk-notification-note"><i class="fas fa-check-circle"></i> WhatsApp notification sent</div>' : ''}
      </div>`;

    return `
      <article class="bulk-card">
        <div class="bulk-card-header">
          <div class="bulk-card-header-left">
            ${statusHTML}
            <span class="bulk-card-name">${escapeHtml(req.customer_name || '—')}</span>
            <span class="bulk-card-ref">${escapeHtml(req.request_number || '—')}</span>
            <span class="bulk-card-contact">${escapeHtml(req.customer_email || '')}${req.customer_email && req.customer_phone ? ' · ' : ''}${escapeHtml(req.customer_phone || '')}</span>
            ${req.queue_number ? `<span class="bulk-card-contact">Queue number: ${escapeHtml(req.queue_number)}</span>` : ''}
          </div>
          <div class="bulk-card-header-right">
            <span class="bulk-card-label">Pickup</span>
            <span class="bulk-card-pickup">${formatPickupDate(req.pickup_date)}</span>
            <span class="bulk-card-pickup-time">${formatPickupTime(req.pickup_time)}</span>
          </div>
        </div>
        <div class="bulk-card-body">
          <div class="bulk-card-items">${itemsHTML || '<div class="bulk-item-line">No items</div>'}</div>
          <div class="bulk-card-total"><span>Estimated Total · ${Number(req.total_cups) || 0} cups</span><span>${formatRM(req.estimated_total)}</span></div>
          ${!isPending ? actionsHTML : ''}
        </div>
        ${isPending ? actionsHTML : ''}
      </article>`;
  }).join('');
  renderBulkPagination(filtered.length);
}

function goToBulkPage(page) {
  const nextPage = Number(page);
  const totalPages = Math.ceil(getFilteredBulkRequests().length / bulkPageSize);
  if (!Number.isInteger(nextPage) || nextPage < 1 || nextPage > totalPages || nextPage === bulkCurrentPage) return;
  bulkCurrentPage = nextPage;
  renderRequests();
}

function renderBulkPagination(totalCount) {
  const container = document.getElementById('bulk-pagination');
  if (!container) return;
  const totalPages = Math.ceil(totalCount / bulkPageSize);
  if (!totalCount) {
    container.innerHTML = '';
    return;
  }
  const start = ((bulkCurrentPage - 1) * bulkPageSize) + 1;
  const end = Math.min(bulkCurrentPage * bulkPageSize, totalCount);
  if (totalPages <= 1) {
    container.innerHTML = `<span class="pagination-summary">Showing 1–${totalCount} of ${totalCount} requests</span>`;
    return;
  }
  const pageButtons = Array.from({ length: totalPages }, (_, index) => {
    const page = index + 1;
    return `<button type="button" class="pagination-btn ${page === bulkCurrentPage ? 'active' : ''}" onclick="goToBulkPage(${page})" aria-label="Page ${page}" ${page === bulkCurrentPage ? 'aria-current="page"' : ''}>${page}</button>`;
  }).join('');
  container.innerHTML = `
    <span class="pagination-summary">Showing ${start}–${end} of ${totalCount} requests</span>
    <div class="pagination-controls">
      <button type="button" class="pagination-btn" onclick="goToBulkPage(${bulkCurrentPage - 1})" ${bulkCurrentPage === 1 ? 'disabled' : ''}>← Previous</button>
      ${pageButtons}
      <button type="button" class="pagination-btn" onclick="goToBulkPage(${bulkCurrentPage + 1})" ${bulkCurrentPage === totalPages ? 'disabled' : ''}>Next →</button>
    </div>
  `;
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

function setupBulkFilters() {
  document.querySelectorAll('.bulk-kpi-card').forEach(card => {
    card.addEventListener('click', () => {
      activeTab = card.dataset.status || 'all';
      bulkCurrentPage = 1;
      renderStats();
      renderRequests();
    });
  });

  const search = document.getElementById('bulk-search');
  search?.addEventListener('input', () => {
    bulkSearchTerm = search.value || '';
    bulkCurrentPage = 1;
    renderRequests();
  });

  const dateFilter = document.getElementById('bulk-date-filter');
  dateFilter?.addEventListener('change', () => {
    bulkDateFilter = dateFilter.value || 'all';
    bulkCurrentPage = 1;
    renderRequests();
  });

  document.getElementById('bulk-clear-filters')?.addEventListener('click', () => {
    bulkSearchTerm = '';
    bulkDateFilter = 'all';
    activeTab = 'all';
    bulkCurrentPage = 1;
    if (search) search.value = '';
    if (dateFilter) dateFilter.value = 'all';
    renderStats();
    renderRequests();
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  createSidebar('bulk-approvals');
  setHeaderDate();
  setupBulkFilters();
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
