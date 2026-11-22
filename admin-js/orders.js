// M Coffee Admin - live Supabase order management

let orders = [];
let activeTab = 'all';
let reschedulingId = null;
let rejectingId = null;
let ordersRealtimeChannel = null;
let refreshTimeout = null;
let currentPage = 1;
let pageSize = 12;
let totalPages = 0;
let totalCount = 0;
let statusCounts = { queued: 0, preparing: 0, ready: 0, completed: 0, cancelled: 0 };
let searchRefreshTimeout = null;

const ORDER_STATUSES = ['queued', 'preparing', 'ready', 'completed', 'cancelled'];

function getSupabaseClient() {
  if (window.supabaseClient && typeof window.supabaseClient.rpc === 'function') {
    return window.supabaseClient;
  }
  if (window.supabase && typeof window.supabase.rpc === 'function') {
    return window.supabase;
  }
  return null;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatStatus(status) {
  return String(status || '').replace(/_/g, ' ').replace(/\b\w/g, character => character.toUpperCase());
}

function formatOrderId(order) {
  return order.order_number || `#${order.id}`;
}

function formatOrderDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString('en-MY');
}

function formatItemOptions(options) {
  const data = options || {};
  const parts = [];
  if (data.temperature) parts.push(data.temperature);
  if (data.milk) parts.push(data.milk);
  if (Array.isArray(data.addons) && data.addons.length) parts.push(data.addons.join(', '));
  if (data.notes) parts.push(data.notes);
  return parts.join(' • ');
}

function normalizeOrder(order) {
  return {
    ...order,
    items: Array.isArray(order.items) ? order.items : []
  };
}

async function loadOrdersFromSupabase() {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase client is unavailable');

  const search = document.getElementById('order-search')?.value.trim() || '';
  const [pageResponse, ...countResponses] = await Promise.all([
    client.rpc('get_staff_orders', {
      p_page: currentPage,
      p_page_size: pageSize,
      p_search: search || null,
      p_status: activeTab === 'all' ? null : activeTab
    }),
    ...ORDER_STATUSES.map(status => client.rpc('get_staff_orders', {
      p_page: 1,
      p_page_size: 1,
      p_search: null,
      p_status: status
    }))
  ]);
  if (pageResponse.error) throw pageResponse.error;
  const countError = countResponses.find(response => response.error);
  if (countError) throw countError.error;

  const { data } = pageResponse;
  const result = data && !Array.isArray(data) ? data : {
    orders: Array.isArray(data) ? data : [],
    page: currentPage,
    page_size: pageSize,
    total_count: Array.isArray(data) ? data.length : 0,
    total_pages: Array.isArray(data) && data.length ? 1 : 0
  };

  ORDER_STATUSES.forEach((status, index) => {
    const countData = countResponses[index].data;
    statusCounts[status] = Number(countData?.total_count ?? (Array.isArray(countData) ? countData.length : 0));
  });

  totalCount = Number(result.total_count || 0);
  totalPages = Number(result.total_pages || 0);

  if (totalPages > 0 && currentPage > totalPages) {
    currentPage = totalPages;
    return loadOrdersFromSupabase();
  }

  if (totalPages === 0) currentPage = 1;
  orders = (Array.isArray(result.orders) ? result.orders : []).map(normalizeOrder);
  renderStats();
  renderOrders();
}

function scheduleRefresh() {
  clearTimeout(refreshTimeout);
  refreshTimeout = setTimeout(() => {
    loadOrdersFromSupabase().catch(error => showToast(`Unable to refresh orders: ${error.message}`, 'error'));
  }, 250);
}

function subscribeToOrderChanges() {
  const client = getSupabaseClient();
  if (!client?.channel) return;

  if (ordersRealtimeChannel) client.removeChannel(ordersRealtimeChannel);
  ordersRealtimeChannel = client
    .channel('admin-order-management-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_status_history' }, scheduleRefresh)
    .subscribe();
}

document.addEventListener('DOMContentLoaded', async () => {
  createSidebar('orders');
  setHeaderDate();

  try {
    await loadOrdersFromSupabase();
    subscribeToOrderChanges();
  } catch (error) {
    console.error('[Admin Orders] Failed to load orders:', error);
    showToast(`Failed to load live orders: ${error.message}`, 'error');
    document.getElementById('orders-grid').innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><div class="empty-title">Unable to load orders</div><div class="empty-desc">Check the Supabase session and try again.</div></div>';
  }
});

// ── Stats Pills ────────────────────────────────
function renderStats() {
  const cards = [
    { status: 'queued', label: 'Queued', icon: 'fa-clock', tone: 'gold' },
    { status: 'preparing', label: 'Preparing', icon: 'fa-mug-hot', tone: 'blue' },
    { status: 'ready', label: 'Ready', icon: 'fa-bell', tone: 'green' },
    { status: 'completed', label: 'Completed', icon: 'fa-circle-check', tone: 'green' },
    { status: 'cancelled', label: 'Cancelled', icon: 'fa-ban', tone: 'red' }
  ];

  document.getElementById('stats-row').innerHTML = cards.map(card => `
    <button type="button"
      class="kpi-card ${card.tone} status-kpi-card ${activeTab === card.status ? 'active' : ''}"
      data-status="${card.status}"
      aria-pressed="${activeTab === card.status}"
      onclick="setTab('${card.status}')"
      style="padding:16px;">
      <div class="kpi-icon"><i class="fas ${card.icon}" aria-hidden="true"></i></div>
      <div class="kpi-value">${statusCounts[card.status] || 0}</div>
      <div class="kpi-label">${card.label}</div>
    </button>
  `).join('');
}

// ── Tab ────────────────────────────────────────
function setTab(tab) {
  activeTab = activeTab === tab ? 'all' : tab;
  currentPage = 1;
  renderStats();
  loadOrdersFromSupabase().catch(error => showToast(`Unable to load orders: ${error.message}`, 'error'));
}

function handleOrderSearch() {
  clearTimeout(searchRefreshTimeout);
  currentPage = 1;
  searchRefreshTimeout = setTimeout(() => {
    loadOrdersFromSupabase().catch(error => showToast(`Unable to search orders: ${error.message}`, 'error'));
  }, 250);
}

function goToOrderPage(page) {
  const nextPage = Number(page);
  if (!Number.isInteger(nextPage) || nextPage < 1 || nextPage > totalPages || nextPage === currentPage) return;
  currentPage = nextPage;
  loadOrdersFromSupabase().catch(error => showToast(`Unable to load order page: ${error.message}`, 'error'));
}

function renderPagination() {
  const container = document.getElementById('orders-pagination');
  if (!container) return;
  if (totalPages <= 1) {
    container.innerHTML = totalCount ? `<span class="pagination-summary">Showing 1–${totalCount} of ${totalCount} orders</span>` : '';
    return;
  }

  const start = ((currentPage - 1) * pageSize) + 1;
  const end = Math.min(currentPage * pageSize, totalCount);
  const pageButtons = Array.from({ length: totalPages }, (_, index) => {
    const page = index + 1;
    return `<button class="pagination-btn ${page === currentPage ? 'active' : ''}" onclick="goToOrderPage(${page})" aria-label="Page ${page}" ${page === currentPage ? 'aria-current="page"' : ''}>${page}</button>`;
  }).join('');

  container.innerHTML = `
    <span class="pagination-summary">Showing ${start}–${end} of ${totalCount} orders</span>
    <div class="pagination-controls">
      <button class="pagination-btn" onclick="goToOrderPage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}>← Previous</button>
      ${pageButtons}
      <button class="pagination-btn" onclick="goToOrderPage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}>Next →</button>
    </div>
  `;
}

// ── Render Cards ───────────────────────────────
function renderOrders() {
  const filtered = orders;

  const grid = document.getElementById('orders-grid');
  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="empty-icon"><i class="fas fa-clipboard-list"></i></div><div class="empty-title">No orders found</div><div class="empty-desc">No ${activeTab === 'all' ? '' : formatStatus(activeTab)} orders at the moment.</div></div>`;
    renderPagination();
    return;
  }

  const statusMap = {
    queued:    { cls: 'badge-warning', label: 'Queued' },
    preparing: { cls: 'badge-info', label: 'Preparing' },
    ready:     { cls: 'badge-success', label: 'Ready' },
    completed: { cls: 'badge-success', label: 'Completed' },
    cancelled: { cls: 'badge-danger', label: 'Cancelled' }
  };

  grid.innerHTML = filtered.map(order => {
    const status = statusMap[order.status] || { cls: 'badge-muted', label: formatStatus(order.status) };
    const initials = String(order.customer_name || '?').split(' ').map(name => name[0]).slice(0, 2).join('').toUpperCase();
    const itemsHTML = order.items.map(item => `
      <div class="order-item-row">
        <span class="order-item-name">${escapeHtml(item.name)} × ${Number(item.quantity || 0)}</span>
        <span class="order-item-price">RM ${Number(item.line_total || 0).toFixed(2)}</span>
      </div>`).join('');

    const actionsHTML = `
      <button class="btn btn-secondary btn-sm" onclick="openOrderDetails(${order.id})"><i class="fas fa-eye"></i> Details</button>
      ${order.status === 'queued' ? `<button class="btn btn-success btn-sm" onclick="updateOrderStatus(${order.id}, 'preparing')"><i class="fas fa-play"></i> Prepare</button>` : ''}
      ${order.status === 'preparing' ? `<button class="btn btn-success btn-sm" onclick="updateOrderStatus(${order.id}, 'ready')"><i class="fas fa-check"></i> Ready</button>` : ''}
      ${order.status === 'ready' ? `<button class="btn btn-success btn-sm" onclick="updateOrderStatus(${order.id}, 'completed')"><i class="fas fa-check-double"></i> Complete</button>` : ''}
      ${order.status === 'queued' ? `<button class="btn btn-ghost btn-sm" onclick="openReschedule(${order.id})"><i class="fas fa-clock"></i></button><button class="btn btn-danger btn-sm" onclick="openReject(${order.id})"><i class="fas fa-times"></i></button>` : ''}
    `;

    const pickup = order.pickup_time ? formatOrderDate(order.pickup_time) : String(order.pickup_mode || '-');

    return `
      <div class="order-card" onclick="openOrderDetails(${order.id})">
        <div class="order-card-header">
          <span class="order-id">${escapeHtml(formatOrderId(order))}</span>
          <span class="badge ${status.cls}">${status.label}</span>
        </div>
        <div class="order-card-body">
          <div class="order-customer">
            <div class="order-avatar">${initials}</div>
            <div>
              <div class="order-cust-name">${escapeHtml(order.customer_name || '-')}</div>
              <div class="order-cust-phone"><i class="fas fa-phone" style="font-size:0.65rem;margin-right:4px;"></i>${escapeHtml(order.customer_phone || '-')}</div>
            </div>
          </div>
          <div class="order-meta-row"><i class="fas fa-calendar-clock"></i> Pickup: ${escapeHtml(pickup)}</div>
          <div class="order-meta-row"><i class="fas fa-calendar-day"></i> Ordered: ${escapeHtml(formatOrderDate(order.created_at))}</div>
          <div class="order-items-list" style="margin-top:12px;">${itemsHTML || '<div class="order-item-name">No items</div>'}</div>
          <div class="order-total-row">
            <span class="order-total-label">Total</span>
            <span class="order-total-val">${formatRM(order.total)}</span>
          </div>
        </div>
        <div class="order-card-footer" onclick="event.stopPropagation()">${actionsHTML}</div>
      </div>`;
  }).join('');
  renderPagination();
}

function openOrderDetails(id) {
  const order = orders.find(item => String(item.id) === String(id));
  if (!order) return;

  const itemsHTML = order.items.map(item => `
    <div class="order-item-row">
      <span class="order-item-name">${escapeHtml(item.name)} × ${Number(item.quantity || 0)}${formatItemOptions(item.options) ? `<br><small>${escapeHtml(formatItemOptions(item.options))}</small>` : ''}</span>
      <span class="order-item-price">RM ${Number(item.line_total || 0).toFixed(2)}</span>
    </div>`).join('');

  document.getElementById('order-details-body').innerHTML = `
    <div class="order-meta-row"><i class="fas fa-hashtag"></i> ${escapeHtml(formatOrderId(order))} (ID ${escapeHtml(order.id)})</div>
    <div class="order-meta-row"><i class="fas fa-user"></i> ${escapeHtml(order.customer_name || '-')}</div>
    <div class="order-meta-row"><i class="fas fa-envelope"></i> ${escapeHtml(order.customer_email || '-')}</div>
    <div class="order-meta-row"><i class="fas fa-phone"></i> ${escapeHtml(order.customer_phone || '-')}</div>
    <div class="order-meta-row"><i class="fas fa-info-circle"></i> Status: ${escapeHtml(formatStatus(order.status))}</div>
    <div class="order-meta-row"><i class="fas fa-clock"></i> Pickup: ${escapeHtml(order.pickup_mode || '-')} ${order.pickup_time ? `(${escapeHtml(formatOrderDate(order.pickup_time))})` : ''}</div>
    <div class="order-meta-row"><i class="fas fa-credit-card"></i> Payment: ${escapeHtml(order.payment_method || '-')}</div>
    <div class="order-items-list" style="margin-top:16px;">${itemsHTML || '<div class="order-item-name">No items</div>'}</div>
    <div class="order-total-row"><span class="order-total-label">Total</span><span class="order-total-val">${formatRM(order.total)}</span></div>
  `;
  openModal('order-details-modal');
}

async function updateOrderStatus(id, status, note = null) {
  if (!ORDER_STATUSES.includes(status)) return;
  const client = getSupabaseClient();
  const order = orders.find(item => String(item.id) === String(id));
  if (!client || !order) return;

  try {
    const { error } = await client.rpc('set_order_status', {
      p_order_id: Number(id),
      p_status: status,
      p_note: note || `Admin updated order to ${status}.`
    });
    if (error) throw error;
    showToast(`Order ${formatOrderId(order)} updated to ${formatStatus(status)}.`, 'success');
    await loadOrdersFromSupabase();
  } catch (error) {
    console.error('[Admin Orders] Status update failed:', error);
    showToast(`Failed to update order: ${error.message}`, 'error');
  }
}

// ── Reschedule ─────────────────────────────────
function openReschedule(id) {
  reschedulingId = id;
  document.getElementById('reschedule-id').textContent = id;
  document.getElementById('new-pickup-time').value = '';
  document.getElementById('reschedule-note').value = '';
  openModal('reschedule-modal');
}
function confirmReschedule() {
  const newTime = document.getElementById('new-pickup-time').value;
  const note    = document.getElementById('reschedule-note').value.trim();
  if (!newTime) { showToast('Please select a new pickup time.', 'error'); return; }
  const client = getSupabaseClient();
  if (!client) return;
  client.from('orders').update({ pickup_time: new Date(newTime).toISOString() }).eq('id', Number(reschedulingId)).then(({ error }) => {
    if (error) throw error;
    closeModal('reschedule-modal');
    showToast(`Order ${reschedulingId} rescheduled${note ? `: ${note}` : ''}.`, 'success');
    return loadOrdersFromSupabase();
  }).catch(error => showToast(`Failed to reschedule order: ${error.message}`, 'error'));
}

// ── Reject ─────────────────────────────────────
function openReject(id) {
  rejectingId = id;
  document.getElementById('reject-id').textContent = id;
  document.getElementById('reject-note').value = '';
  openModal('reject-modal');
}
function confirmReject() {
  const note = document.getElementById('reject-note').value.trim();
  closeModal('reject-modal');
  updateOrderStatus(rejectingId, 'cancelled', note || 'Order cancelled by admin.');
}
