// ========== GLOBAL STATE ==========
let orders = [];
let scheduledOrders = [];
let currentOrderId = null;
let currentQueueTime = 0;
let _supabaseClientCache = null;
let ordersRealtimeChannel = null;
let refreshTimeout = null;
let roleLookupComplete = false;

// ========== DOM ELEMENTS ==========
const modal = document.getElementById('orderModal');
const modalBody = document.getElementById('modalBody');
const modalClose = document.getElementById('modalClose');
const modalReadyBtn = document.getElementById('modalReadyBtn');
const modalTimeUp = document.getElementById('modalTimeUp');
const modalTimeDown = document.getElementById('modalTimeDown');
const modalQueueTimeSpan = document.getElementById('modalQueueTime');
const staffNameEl = document.getElementById('staffName');
const staffRoleEl = document.getElementById('staffRole');

// ========== HELPERS ==========
function getSupabaseClient() {
  if (_supabaseClientCache) {
    return _supabaseClientCache;
  }

  if (typeof window.supabase !== 'undefined' && typeof window.supabase.from === 'function') {
    _supabaseClientCache = window.supabase;
    return _supabaseClientCache;
  }

  if (typeof window.supabaseClient !== 'undefined' && window.supabaseClient) {
    _supabaseClientCache = window.supabaseClient;
    return _supabaseClientCache;
  }

  return null;
}

function showToast(message) {
  const toast = document.createElement('div');
  toast.className = 'toast-notification';
  toast.textContent = String(message ?? '');
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

function updateClock() {
  const now = new Date();
  const clockElement = document.getElementById('clock');
  if (clockElement) {
    clockElement.innerText = now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }
}

setInterval(updateClock, 1000);
updateClock();

function isScheduledOrder(order) {
  return String(order?.pickup_mode || '').toLowerCase() === 'schedule' || Boolean(order?.pickup_time);
}

function formatScheduledTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString();
}

function formatOrderTime(value) {
  if (!value) return 'just now';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'just now';
  const diffMinutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (diffMinutes <= 0) return 'just now';
  if (diffMinutes === 1) return '1 min ago';
  return `${diffMinutes} mins ago`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function formatItemModifiers(options) {
  const parts = [];
  const data = options || {};
  if (data.temperature) parts.push(data.temperature);
  if (data.milk) parts.push(data.milk);
  if (Array.isArray(data.addons) && data.addons.length) parts.push(data.addons.join(', '));
  if (data.notes) parts.push(data.notes);
  return parts.map(escapeHtml).join(' • ') || 'No modifiers';
}

function normalizeOrderRow(order, itemsByOrderId) {
  const items = itemsByOrderId.get(order.id) || [];
  return {
    ...order,
    items,
    queueTime: Number(order.estimated_minutes ?? 5),
    scheduledTime: order.pickup_time,
    isScheduled: isScheduledOrder(order),
    time: formatOrderTime(order.created_at)
  };
}

function splitOrdersBySchedule(rows) {
  const active = [];
  const scheduled = [];

  rows.forEach(order => {
    if (isScheduledOrder(order)) {
      scheduled.push(order);
    } else {
      active.push(order);
    }
  });

  scheduled.sort((a, b) => new Date(a.pickup_time || a.created_at) - new Date(b.pickup_time || b.created_at));
  active.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

  return { active, scheduled };
}

function getStatusLabel(status) {
  const labels = {
    queued: 'Queued',
    preparing: 'Preparing',
    ready: 'Ready',
    completed: 'Completed',
    cancelled: 'Cancelled'
  };

  return labels[status] || String(status || '').toUpperCase();
}

function statusBadgeClass(status) {
  if (status === 'preparing') return 'status-preparing';
  if (status === 'ready') return 'status-ready';
  return 'status-preparing';
}

function safeEmail(value) {
  return escapeHtml(String(value || '').trim() || '-');
}

function safeText(value) {
  return escapeHtml(String(value || '').trim() || '-');
}

function roleIsAllowed() {
  // Only trust the role if lookup has completed
  if (!roleLookupComplete) return false;
  
  const role = String(window.currentUser?.role || '').toLowerCase();
  const allowed = role === 'staff' || role === 'admin';
  console.log('[Staff Orders] roleIsAllowed check:', { role, allowed, currentUser: window.currentUser });
  return allowed;
}

async function hydrateCurrentUser() {
  const client = getSupabaseClient();
  if (!client) return;

  // If role is already allowed, mark lookup complete
  if (window.currentUser?.role === 'staff' || window.currentUser?.role === 'admin') {
    roleLookupComplete = true;
    return;
  }

  try {
    // Wait for supabase-client.js to populate the role (with retries)
    for (let i = 0; i < 15; i++) {
      if (window.currentUser?.role === 'staff' || window.currentUser?.role === 'admin') {
        console.log('[Staff Orders] Role found after retry:', window.currentUser?.role);
        roleLookupComplete = true;
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    // If still no role, try fetching again manually
    const { data } = await client.auth.getSession();
    const sessionUser = data?.session?.user;

    if (sessionUser) {
      window.currentUser = sessionUser;
      window.supabaseAuthenticated = true;
      if (typeof fetchUserRole === 'function') {
        await fetchUserRole(sessionUser.id);
        console.log('[Staff Orders] Manual role fetch completed:', window.currentUser?.role);
      }
    }
  } catch (error) {
    console.warn('[Staff Orders] Unable to restore auth session:', error.message);
  } finally {
    roleLookupComplete = true;
  }
}

function setUnauthorizedState() {
  const container = document.querySelector('.content-area');
  if (container) {
    container.innerHTML = `
      <div class="empty-state" style="padding:40px;text-align:center;">
        <h3>Access denied</h3>
        <p>You need a staff account to view order management.</p>
      </div>
    `;
  }
}

function clearRealtimeChannel() {
  const client = getSupabaseClient();
  if (client && ordersRealtimeChannel) {
    client.removeChannel(ordersRealtimeChannel);
    ordersRealtimeChannel = null;
  }
}

function debounceRefresh() {
  clearTimeout(refreshTimeout);
  refreshTimeout = setTimeout(() => {
    loadOrdersFromSupabase().catch(error => {
      console.error('[Staff Orders] Refresh failed:', error);
    });
  }, 250);
}

// ========== DATA LOADING ==========
async function loadOrdersFromSupabase() {
  const client = getSupabaseClient();

  if (!client) {
    throw new Error('Supabase client is unavailable');
  }

  const [ordersResult, itemsResult] = await Promise.all([
    client
      .from('orders')
      .select('id, order_number, customer_name, customer_email, customer_phone, subtotal, tax, total, pickup_mode, pickup_time, status, created_at, updated_at, queue_number, estimated_minutes')
      .order('created_at', { ascending: false }),
    client
      .from('order_items')
      .select('order_id, name, quantity, options, line_total')
      .order('created_at', { ascending: true })
  ]);

  if (ordersResult.error) {
    throw ordersResult.error;
  }

  if (itemsResult.error) {
    throw itemsResult.error;
  }

  const itemsByOrderId = new Map();
  (itemsResult.data || []).forEach(item => {
    const current = itemsByOrderId.get(item.order_id) || [];
    current.push(item);
    itemsByOrderId.set(item.order_id, current);
  });

  const normalized = (ordersResult.data || []).map(order => normalizeOrderRow(order, itemsByOrderId));
  const split = splitOrdersBySchedule(normalized);

  orders = split.active;
  scheduledOrders = split.scheduled;

  renderAll();
}

function subscribeToOrderChanges() {
  const client = getSupabaseClient();
  if (!client) return;

  clearRealtimeChannel();

  ordersRealtimeChannel = client
    .channel('staff-order-management-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, debounceRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, debounceRefresh)
    .subscribe();
}

// ========== STAFF METADATA ==========
function renderStaffIdentity() {
  const name = window.currentUser?.name || window.currentUser?.user_metadata?.full_name || window.currentUser?.email || 'Staff Member';
  if (staffNameEl) {
    staffNameEl.innerText = name;
  }

  if (staffRoleEl) {
    const role = String(window.currentUser?.role || 'staff').toLowerCase();
    staffRoleEl.innerText = role === 'admin' ? 'Admin' : 'Barista';
  }
}

// ========== MODAL FUNCTIONS ==========
function openOrderModal(orderId) {
  const order = orders.find(o => String(o.id) === String(orderId));
  if (!order) return;

  currentOrderId = orderId;
  currentQueueTime = Number(order.queueTime || 0);

  if (modalQueueTimeSpan) {
    modalQueueTimeSpan.innerText = currentQueueTime;
  }

  const itemsHtml = (order.items || []).map(item => `
    <div class="order-detail-item">
      <div>
        <div class="order-detail-name">${safeText(item.name)}</div>
        <div class="order-detail-modifier">${formatItemModifiers(item.options)}</div>
      </div>
      <div class="order-detail-qty">x${Number(item.quantity || 1)}</div>
    </div>
  `).join('');

  const statusHtml = `
    <div class="order-detail-section">
      <div class="order-detail-id">Order #${safeText(order.order_number || order.id)}</div>
      ${order.isScheduled ? '<div class="order-type-badge scheduled">Scheduled Order</div>' : '<div class="order-type-badge regular">Regular Order</div>'}
      <div class="order-scheduled-time">Customer: ${safeText(order.customer_name)} • ${safeEmail(order.customer_email)}</div>
      ${order.scheduledTime ? `<div class="order-scheduled-time">Scheduled for: ${formatScheduledTime(order.scheduledTime)}</div>` : ''}
    </div>
  `;

  if (modalBody) {
    modalBody.innerHTML = `${statusHtml}${itemsHtml}`;
  }

  modal?.classList.add('active');
}

function closeModal() {
  modal?.classList.remove('active');
  currentOrderId = null;
}

// ========== ORDER UPDATES ==========
async function updateOrderStatus(orderId, newStatus, message) {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const currentOrder = [...orders, ...scheduledOrders].find(order => String(order.id) === String(orderId));
    if (!currentOrder) throw new Error('Order is no longer available. Refresh the page and try again.');

    const { error } = await client.rpc('set_order_status', {
      p_order_id: Number(orderId),
      p_status: newStatus,
      p_note: message || null,
      p_expected_current_status: currentOrder.status
    });

    if (error) throw error;

    showToast(message || `Order ${orderId} updated to ${getStatusLabel(newStatus)}.`);
    await loadOrdersFromSupabase();
    return true;
  } catch (error) {
    console.error('[Staff Orders] Error updating status:', error);
    showToast(`Error updating order: ${error.message}`);
    return false;
  }
}

async function updateQueueTime(orderId, newTime) {
  const client = getSupabaseClient();
  if (!client) return;

  try {
    const minutes = Number(newTime);
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 240) {
      throw new Error('Estimated preparation time must be between 0 and 240 minutes.');
    }

    const { error } = await client.rpc('set_order_estimated_minutes', {
      p_order_id: Number(orderId),
      p_minutes: minutes
    });

    if (error) throw error;
    await loadOrdersFromSupabase();
  } catch (error) {
    console.error('[Staff Orders] Error updating estimated preparation time:', error);
    showToast('Error updating estimated time: ' + error.message);
  }
}

function increaseTime() {
  if (currentOrderId) {
    currentQueueTime++;
    if (modalQueueTimeSpan) modalQueueTimeSpan.innerText = currentQueueTime;
    updateQueueTime(currentOrderId, currentQueueTime);
    showToast(`Estimated preparation time increased to ${currentQueueTime} min${currentQueueTime !== 1 ? 's' : ''}`);
  }
}

function decreaseTime() {
  if (currentOrderId && currentQueueTime > 0) {
    currentQueueTime--;
    if (modalQueueTimeSpan) modalQueueTimeSpan.innerText = currentQueueTime;
    updateQueueTime(currentOrderId, currentQueueTime);
    showToast(`Estimated preparation time decreased to ${currentQueueTime} min${currentQueueTime !== 1 ? 's' : ''}`);
  } else if (currentQueueTime === 0) {
    showToast('Estimated preparation time cannot be negative');
  }
}

async function markOrderAsReadyFromModal() {
  if (!currentOrderId) return;

  const order = orders.find(o => String(o.id) === String(currentOrderId));
  if (!order) return;

  if (order.status === 'ready') {
    showToast(`Order ${order.order_number || order.id} is already marked as READY.`);
    closeModal();
    return;
  }

  if (order.status === 'completed') {
    showToast(`Order ${order.order_number || order.id} is already COMPLETED.`);
    closeModal();
    return;
  }

  await updateOrderStatus(currentOrderId, 'ready', `Order ${order.order_number || order.id} is READY for pickup!`);
  closeModal();
}

async function setOrderToPreparing(orderId) {
  await updateOrderStatus(orderId, 'preparing', `Order ${orderId} is now being prepared.`);
}

async function setOrderToCompleted(orderId) {
  await updateOrderStatus(orderId, 'completed', `Order ${orderId} is completed.`);
}

// ========== RENDERERS ==========
function renderScheduledTable() {
  const tbody = document.getElementById('scheduledTableBody');
  if (!tbody) return;

  tbody.innerHTML = '';

  if (scheduledOrders.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:48px;color:#7A8A7A;">No scheduled orders.</td></tr>';
    return;
  }

  scheduledOrders.forEach(order => {
    const itemsText = (order.items || []).map(item => `${safeText(item.name)} x${Number(item.quantity || 1)}${formatItemModifiers(item.options) !== 'No modifiers' ? ` (${formatItemModifiers(item.options)})` : ''}`).join(', ');
    const scheduledTimeDisplay = formatScheduledTime(order.scheduledTime);

    let statusStyle = '';
    let statusText = '';
    let actionButton = '';

    if (order.status === 'queued') {
      statusStyle = 'background:#E8A735;color:white;';
      statusText = 'Queued';
      actionButton = `<button class="accept-scheduled-btn" data-id="${order.id}">Start</button>`;
    } else if (order.status === 'preparing') {
      statusStyle = 'background:#5E8C61;color:white;';
      statusText = 'Preparing';
      actionButton = `<button class="accept-scheduled-btn" data-id="${order.id}">Ready</button>`;
    } else if (order.status === 'ready') {
      statusStyle = 'background:#6C8E6F;color:white;';
      statusText = 'Ready';
      actionButton = `<button class="accept-scheduled-btn" data-id="${order.id}">Completed</button>`;
    } else {
      statusStyle = 'background:#8A9A8A;color:white;';
      statusText = getStatusLabel(order.status);
      actionButton = '<span style="color:#8A9A8A;font-size:12px;">-</span>';
    }

    const row = document.createElement('tr');
    row.innerHTML = `
      <td style="font-weight:600;">#${safeText(order.order_number || order.id)} <span class="scheduled-badge">Scheduled</span></td>
      <td>${itemsText || '-'}</td>
      <td>${scheduledTimeDisplay}</td>
      <td><span class="status-badge-small" style="${statusStyle}">${statusText}</span></td>
      <td>${actionButton}</td>
    `;
    tbody.appendChild(row);
  });

  document.querySelectorAll('.accept-scheduled-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const order = scheduledOrders.find(item => String(item.id) === String(btn.dataset.id));
      if (!order) return;

      if (order.status === 'queued') {
        await setOrderToPreparing(order.id);
      } else if (order.status === 'preparing') {
        await updateOrderStatus(order.id, 'ready', `Order ${order.order_number || order.id} is READY for pickup!`);
      } else if (order.status === 'ready') {
        await setOrderToCompleted(order.id);
      }
    });
  });
}

function renderOrders() {
  const container = document.getElementById('ordersGrid');
  if (!container) return;

  container.innerHTML = '';

  const sortedOrders = [...orders].sort((a, b) => (new Date(b.created_at || 0) - new Date(a.created_at || 0)));

  if (sortedOrders.length === 0) {
    container.innerHTML = '<div class="empty-state" style="padding:32px;">No active orders.</div>';
    return;
  }

  sortedOrders.forEach(order => {
    const card = document.createElement('div');
    card.className = `order-card ${order.status === 'ready' ? 'ready-glow' : ''}`;

    const itemsHtml = (order.items || []).map(item => `
      <div class="item">
        <span class="item-name">${safeText(item.name)} x${Number(item.quantity || 1)}</span>
        <span class="item-modifier">- ${formatItemModifiers(item.options)}</span>
      </div>
    `).join('');

    const statusBadge = order.status === 'queued'
      ? '<div class="status-badge status-preparing">Queued</div>'
      : order.status === 'preparing'
        ? '<div class="status-badge status-preparing">In Progress</div>'
        : order.status === 'ready'
          ? '<div class="status-badge status-ready">Ready for Pickup</div>'
          : `<div class="status-badge status-ready">${getStatusLabel(order.status)}</div>`;

    const timeDisplay = order.time || formatOrderTime(order.created_at);
    const scheduledBadge = order.isScheduled ? '<span class="card-scheduled-badge">Scheduled</span>' : '';
    const isCompleted = order.status === 'completed';

    card.innerHTML = `
      <div class="order-header">
        <span class="order-id">#${safeText(order.order_number || order.id)} ${scheduledBadge}</span>
        <span class="order-time">${timeDisplay}</span>
      </div>
      <div class="order-items">${itemsHtml}</div>
      ${statusBadge}
      <div class="order-actions">
        <button class="status-btn accept" data-id="${order.id}" data-status="queued">Accept</button>
        <button class="status-btn pending" data-id="${order.id}" data-status="queued">Pending</button>
        <button class="status-btn preparing" data-id="${order.id}" data-status="preparing">Preparing</button>
        <button class="status-btn ready" data-id="${order.id}" data-status="ready" ${isCompleted ? 'disabled style="opacity:0.5; cursor:not-allowed;"' : ''}>Ready</button>
        <button class="status-btn completed" data-id="${order.id}" data-status="completed">Completed</button>
      </div>
    `;

    const btns = card.querySelectorAll('.status-btn');
    btns.forEach(btn => {
      if (btn.dataset.status === order.status || (btn.dataset.status === 'queued' && order.status === 'queued')) {
        btn.classList.add('active');
      }

      btn.addEventListener('click', async function () {
        const orderId = this.dataset.id;
        const newStatus = this.dataset.status;
        const current = orders.find(o => String(o.id) === String(orderId)) || scheduledOrders.find(o => String(o.id) === String(orderId));
        if (!current) return;

        if (newStatus === 'queued') {
          await updateOrderStatus(orderId, 'queued', `Order #${current.order_number || orderId} is queued.`);
        } else if (newStatus === 'preparing') {
          await setOrderToPreparing(orderId);
        } else if (newStatus === 'ready') {
          await updateOrderStatus(orderId, 'ready', `Order #${current.order_number || orderId} is READY for pickup!`);
        } else if (newStatus === 'completed') {
          await setOrderToCompleted(orderId);
        }
      });
    });

    card.addEventListener('click', (e) => {
      const button = e.target.closest('.status-btn');
      if (!button) {
        openOrderModal(order.id);
      }
    });

    container.appendChild(card);
  });
}

function renderAll() {
  renderScheduledTable();
  renderOrders();
}

// ========== INITIALIZATION ==========
async function initializeOrderManagement() {
  await hydrateCurrentUser();

  if (!window.currentUser?.id) {
    window.location.replace('Login.html');
    return;
  }

  if (!roleIsAllowed()) {
    setUnauthorizedState();
    return;
  }

  renderStaffIdentity();

  try {
    await loadOrdersFromSupabase();
    subscribeToOrderChanges();
  } catch (error) {
    console.error('[Staff Orders] Failed to load orders:', error);
    showToast(`Failed to load orders: ${error.message}`);
  }

  if (modalClose) modalClose.addEventListener('click', closeModal);
  if (modalReadyBtn) modalReadyBtn.addEventListener('click', markOrderAsReadyFromModal);
  if (modalTimeUp) modalTimeUp.addEventListener('click', increaseTime);
  if (modalTimeDown) modalTimeDown.addEventListener('click', decreaseTime);
  if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
}

document.addEventListener('DOMContentLoaded', () => {
  initializeOrderManagement();
});
