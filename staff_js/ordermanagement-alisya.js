// Staff Order Management - loads customer orders from Supabase and renders the staff dashboard.

let staffSupabaseClient = null;
let activeOrders = [];
let scheduledOrders = [];
let currentOrderId = null;

let currentEstimatedMinutes = 5;
let currentEstimatedReadyAt = null;
let currentPaymentDetails = {};

let realtimeChannel = null;

// Match the Admin API URL configuration used by the existing admin pages.
// Deployments may provide a separate API origin; otherwise use the same-origin
// reverse proxy. Local development uses the Node Admin API on port 8787.
function getStaffOrderManagementApiBaseUrl() {
  const configuredBase =
    window.ADMIN_API_BASE_URL ||
    window.MCOFFEE_API_BASE_URL ||
    document.querySelector('meta[name="admin-api-base-url"]')?.content?.trim();

  if (configuredBase) {
    return String(configuredBase).replace(/\/$/, '');
  }

  if (window.location && ['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    return 'http://127.0.0.1:8787';
  }

  if (
    window.location &&
    window.location.origin &&
    !window.location.origin.startsWith('file:') &&
    window.location.origin !== 'null'
  ) {
    return window.location.origin.replace(/\/$/, '');
  }

  throw new Error('Admin API URL is not configured. Set window.ADMIN_API_BASE_URL to the deployed API origin.');
}

// Preparation warnings
let preparationWarningOrders = new Set();
let preparationTimeUpOrders = new Set();
let dismissedPreparationWarningOrders = new Set();
let currentStaffAlertOrderKey = null;
let currentStaffAlertOrderId = null;

// Staff countdown
let staffCountdownInterval = null;
let staffCountdownWarningShown = false;

// ========== SEARCH VARIABLES ==========
let currentSearchQuery = '';
let searchDebounceTimer = null;

const modal = document.getElementById('orderModal');
const modalBody = document.getElementById('modalBody');
const modalClose = document.getElementById('modalClose');
const modalTimeDown = document.getElementById('modalTimeDown');
const modalTimeUp = document.getElementById('modalTimeUp');
const modalQueueTimeSpan = document.getElementById('modalQueueTime');
const modalReadyBtn = document.getElementById('modalReadyBtn');
const modalPreparingBtn = document.getElementById('modalPreparingBtn');
const modalCompletedBtn = document.getElementById('modalCompletedBtn');

function getModalActionButtons() {
  return [modalPreparingBtn, modalReadyBtn, modalCompletedBtn].filter(Boolean);
}

function setModalActionSelection(status) {
  const selectedStatus = String(status || '').toLowerCase();

  getModalActionButtons().forEach(button => {
    const buttonStatus = String(button.dataset.status || '').toLowerCase();
    const isSelected = buttonStatus === selectedStatus;
    button.classList.toggle('is-active', isSelected);
    button.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
  });
}

function getSupabaseClient() {
  if (staffSupabaseClient) {
    return staffSupabaseClient;
  }

  if (window.supabase && typeof window.supabase.from === 'function') {
    staffSupabaseClient = window.supabase;
    return staffSupabaseClient;
  }

  if (window.supabaseClient && typeof window.supabaseClient.from === 'function') {
    staffSupabaseClient = window.supabaseClient;
    return staffSupabaseClient;
  }

  return null;
}

function isAllowedRole() {
  const role = String(window.currentUser?.role || '').toLowerCase();
  return role === 'staff' || role === 'admin';
}

async function waitForAllowedRole(maxAttempts = 60) {
  if (isAllowedRole()) {
    return true;
  }

  if (window.supabaseAuthReady && typeof window.supabaseAuthReady.then === 'function') {
    try {
      await window.supabaseAuthReady;
    } catch (error) {
      console.warn('[Staff Orders] Auth ready wait failed:', error.message);
    }
  }

  if (isAllowedRole()) {
    return true;
  }

  const client = getSupabaseClient();
  if (client) {
    try {
      const { data } = await client.auth.getSession();
      const sessionUser = data?.session?.user;
      if (sessionUser && typeof fetchUserRole === 'function') {
        window.currentUser = sessionUser;
        window.supabaseAuthenticated = true;
        await fetchUserRole(sessionUser.id);
      }
    } catch (error) {
      console.warn('[Staff Orders] Failed to restore auth session:', error.message);
    }
  }

  return isAllowedRole();
}

function showError(message) {
  console.error('[Staff Orders]', message);
  const errorDiv = document.getElementById('errorMessage');
  if (errorDiv) {
    errorDiv.textContent = message;
    errorDiv.style.display = 'block';
  }
}

function showToast(message) {
  const toast = document.createElement('div');
  toast.textContent = message;
  toast.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 20px;
    background: #4CAF50;
    color: white;
    padding: 12px 16px;
    border-radius: 6px;
    z-index: 9999;
    box-shadow: 0 10px 24px rgba(0,0,0,0.18);
  `;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2500);
}

function getDefaultEstimatedMinutes(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const itemCount = items.reduce((total, item) => total + Number(item?.quantity || 1), 0);
  return Math.max(5, itemCount * 5 || 5);
}

function normalizeEstimatedMinutes(value, order) {
  const minutes = Number.parseInt(value, 10);

  if (Number.isInteger(minutes) && minutes >= 0 && minutes <= 240) {
    return minutes;
  }

  return getDefaultEstimatedMinutes(order);
}

function getEstimatedMinutesFromOrder(order) {
  return normalizeEstimatedMinutes(
    order?.estimated_minutes,
    order
  );
}

function getEstimatedReadyAtFromOrder(order) {
  return order?.estimated_ready_at || null;
}

function getPreparationCountdownKey(order) {
  if (!order) return null;

  return `${order.id}-${order.estimated_ready_at || 'no-time'}`;
}

// ========== STAFF PREPARATION COUNTDOWN ==========

function stopStaffCountdown() {
  if (staffCountdownInterval) {
    clearInterval(staffCountdownInterval);
    staffCountdownInterval = null;
  }

  staffCountdownWarningShown = false;
}

function getStaffRemainingSeconds() {
  if (!currentEstimatedReadyAt) {
    return null;
  }

  const remainingMilliseconds =
    new Date(currentEstimatedReadyAt).getTime() - Date.now();

  return Math.max(
    0,
    Math.ceil(remainingMilliseconds / 1000)
  );
}

function getRemainingSecondsForOrder(order) {
  if (!order?.estimated_ready_at) return null;
  const readyAt = new Date(order.estimated_ready_at).getTime();
  if (!Number.isFinite(readyAt)) return null;
  return Math.max(0, Math.ceil((readyAt - Date.now()) / 1000));
}

function formatCountdown(seconds) {
  if (seconds === null) return 'Timer unavailable';
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

// Refresh visible staff countdowns from the database's estimated_ready_at.
function updatePreparationCountdownDisplays() {
  document.querySelectorAll('[data-countdown-order-id]').forEach(element => {
    const order = activeOrders.find(
      item => String(item.id) === String(element.dataset.countdownOrderId)
    );
    if (!order || String(order.status).toLowerCase() !== 'preparing') return;

    const remainingSeconds = getRemainingSecondsForOrder(order);
    element.textContent = formatCountdown(remainingSeconds);
    element.classList.toggle('is-time-up', remainingSeconds === 0);
  });

  const modalCountdown = document.getElementById('modalCountdownDisplay');
  if (modalCountdown && currentOrderId != null) {
    const order = [...activeOrders, ...scheduledOrders].find(
      item => String(item.id) === String(currentOrderId)
    );

    if (order && String(order.status).toLowerCase() === 'preparing') {
      const remainingSeconds = getRemainingSecondsForOrder(order);
      modalCountdown.textContent = `Time remaining: ${formatCountdown(remainingSeconds)}`;
      modalCountdown.classList.toggle('is-time-up', remainingSeconds === 0);
      modalCountdown.style.display = 'inline-flex';
    } else {
      modalCountdown.textContent = '';
      modalCountdown.style.display = 'none';
      modalCountdown.classList.remove('is-time-up');
    }
  }
}

function syncEstimatedMinutesDisplay(minutes) {
  const estimatedMinutesElement = document.getElementById('orderEstimatedMinutes');
  const label = `${minutes} min${minutes === 1 ? '' : 's'}`;

  if (modalQueueTimeSpan) {
    modalQueueTimeSpan.innerText = minutes;
  }

  if (estimatedMinutesElement) {
    estimatedMinutesElement.innerText = label;
  }
}

// Preparation-time controls are only available once an order is Preparing.
function findStaffOrder(orderId) {
  if (orderId == null) return null;

  return [...activeOrders, ...scheduledOrders].find(
    order => String(order.id) === String(orderId)
  ) || null;
}

function syncPreparationTimeControls(order) {
  const isPreparing = String(order?.status || '').toLowerCase() === 'preparing';
  const canDecrease = isPreparing && currentEstimatedMinutes > 0;
  const canIncrease = isPreparing && currentEstimatedMinutes < 240;

  if (modalTimeDown) {
    modalTimeDown.disabled = !canDecrease;
    modalTimeDown.setAttribute('aria-disabled', String(!canDecrease));
  }

  if (modalTimeUp) {
    modalTimeUp.disabled = !canIncrease;
    modalTimeUp.setAttribute('aria-disabled', String(!canIncrease));
  }
}

function getCurrentPreparingOrder() {
  const order = findStaffOrder(currentOrderId);

  if (!order || String(order.status || '').toLowerCase() !== 'preparing') {
    return null;
  }

  return order;
}

function updateClock() {
  const clockElement = document.getElementById('clock');
  if (!clockElement) return;

  clockElement.textContent = new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function isScheduledOrder(order) {
  return String(order?.pickup_mode || '').toLowerCase() === 'schedule' || Boolean(order?.pickup_time);
}

function isCompletedOrder(order) {
  return String(order?.status || '').toLowerCase() === 'completed';
}

function formatScheduledTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

function formatItemModifiers(options) {
  const data = options || {};
  const parts = [];

  if (data.temperature) parts.push(data.temperature);
  if (data.milk) parts.push(data.milk);

  const milkLabel = String(data.milk || '').trim().toLowerCase();
  const displayAddons = Array.isArray(data.addons)
    ? data.addons.filter(addon => {
        const name = String(addon || '').trim().toLowerCase();
        return name && !name.includes('milk') && name !== milkLabel;
      })
    : [];

  if (displayAddons.length) parts.push(displayAddons.join(', '));
  if (data.notes) parts.push(data.notes);

  return parts.join(' • ') || 'No modifiers';
}

function splitOrdersBySchedule(rows) {
  const active = [];
  const scheduled = [];

  rows.forEach(order => {
    if (isCompletedOrder(order)) {
      return;
    }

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

function mergeOrderRows(ordersData, itemsData) {
  const itemsByOrderId = new Map();

  (itemsData || []).forEach(item => {
    const current = itemsByOrderId.get(item.order_id) || [];
    current.push(item);
    itemsByOrderId.set(item.order_id, current);
  });

  return (ordersData || []).map(order => ({
    ...order,
    items: itemsByOrderId.get(order.id) || []
  }));
}

function normalizeRpcOrder(order) {
  return {
    ...order,
    items: Array.isArray(order.items) ? order.items : []
  };
}

async function loadOrdersFromSupabase() {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase client is unavailable');
  }

  // The database intentionally exposes staff order data through this RPC.
  // Do not fall back to direct table reads: authenticated has SELECT only
  // and orders must remain protected by the database permission model.
  const { data: rpcRows, error: rpcError } = await client.rpc('get_staff_orders_live');

  if (rpcError) {
    throw new Error(`Unable to load staff orders: ${rpcError.message}`);
  }

  if (!Array.isArray(rpcRows)) {
    throw new Error('The get_staff_orders RPC returned an unexpected response.');
  }

  const normalized = rpcRows.map(normalizeRpcOrder);
  const split = splitOrdersBySchedule(normalized);
  activeOrders = split.active;
  scheduledOrders = split.scheduled;

  renderAll();
  checkPreparationTimeWarnings();

  console.log('[Staff Orders] Loaded through secured RPC:', {
    active: activeOrders.length,
    scheduled: scheduledOrders.length
  });

  return normalized;
}

function renderScheduledOrders() {
  const tbody = document.getElementById('scheduledTableBody');
  if (!tbody) return;

  tbody.innerHTML = '';

  if (scheduledOrders.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:32px;color:#8A8A8A;">No scheduled orders.  </td></tr>';
    return;
  }

  scheduledOrders.forEach(order => {
    const itemsText = (order.items || []).map(item => `${escapeHtml(item.name || 'Item')} x${escapeHtml(item.quantity ?? 1)}`).join(', ');
    const row = document.createElement('tr');

    row.innerHTML = `
      <td style="font-weight:600;">#${escapeHtml(order.order_number || order.id)} </td>
      <td>${itemsText || '-'}</td>
      <td>${formatScheduledTime(order.pickup_time)}</td>
      <td><span class="status-badge-small">${escapeHtml(String(order.status || '').toUpperCase())}</span></td>
      <td><button class="view-order-btn" data-id="${order.id}">View</button></td>
    `;

    tbody.appendChild(row);
  });

  tbody.querySelectorAll('.view-order-btn').forEach(button => {
    button.addEventListener('click', () => {
      const order = scheduledOrders.find(item => String(item.id) === String(button.dataset.id));
      if (order) showOrderDetails(order);
    });
  });
}

// ========== SEARCH FUNCTIONS ==========
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function highlightText(text, query) {
  if (!query || !text || text === '-') return escapeHtml(text);
  
  const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escapedQuery})`, 'gi');
  
  return escapeHtml(text.toString()).replace(regex, '<mark style="background: #FFE4B5; border-radius: 3px; padding: 0 2px;">$1</mark>');
}

function filterOrdersBySearch(orders, searchQuery) {
  if (!searchQuery || searchQuery.trim() === '') {
    return orders;
  }
  
  const query = searchQuery.toLowerCase().trim();
  
  return orders.filter(order => {
    const orderNumber = String(order.order_number || order.id || '').toLowerCase();
    if (orderNumber.includes(query)) return true;
    
    const customerName = String(order.customer_name || '').toLowerCase();
    if (customerName.includes(query)) return true;
    
    const customerEmail = String(order.customer_email || '').toLowerCase();
    if (customerEmail.includes(query)) return true;
    
    const customerPhone = String(order.customer_phone || '').toLowerCase();
    if (customerPhone.includes(query)) return true;
    
    const items = order.items || [];
    const itemsText = items.map(item => String(item.name || '').toLowerCase()).join(' ');
    if (itemsText.includes(query)) return true;
    
    return false;
  });
}

function updateSearchResultsCount(visibleCount, totalCount) {
  const countElement = document.getElementById('searchResultsCount');
  if (countElement) {
    if (currentSearchQuery && currentSearchQuery.trim() !== '') {
      countElement.innerHTML = `<i class="material-icons" style="font-size:14px; margin-right:4px;">search</i> ${visibleCount} of ${totalCount}`;
    } else {
      countElement.innerHTML = `<i class="material-icons" style="font-size:14px; margin-right:4px;">assignment</i> ${totalCount} order${totalCount !== 1 ? 's' : ''}`;
    }
  }
}

function setupSearchListener() {
  const searchInput = document.getElementById('orderSearchInput');
  const clearBtn = document.getElementById('clearSearchBtn');
  
  if (!searchInput) return;
  
  searchInput.addEventListener('input', (e) => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      currentSearchQuery = e.target.value || '';
      renderActiveOrdersWithSearch();
    }, 300);
  });
  
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      currentSearchQuery = '';
      renderActiveOrdersWithSearch();
      searchInput.focus();
    });
  }
}

function initializeSearch() {
  setupSearchListener();
}

function renderActiveOrdersWithSearch() {
  const container = document.getElementById('ordersGrid');
  if (!container) return;
  
  // Clear container completely
  container.innerHTML = '';
  
  // Filter out completed orders
  let visibleOrders = activeOrders.filter(order => !isCompletedOrder(order));
  const totalOrders = visibleOrders.length;
  
  // Apply search filter - THIS HIDES NON-MATCHING ORDERS
  const filteredOrders = filterOrdersBySearch(visibleOrders, currentSearchQuery);
  visibleOrders = filteredOrders;
  
  // Update results count
  updateSearchResultsCount(visibleOrders.length, totalOrders);
  
  // Show/hide clear button
  const clearBtn = document.getElementById('clearSearchBtn');
  if (clearBtn) {
    clearBtn.style.display = (currentSearchQuery && currentSearchQuery.trim() !== '') ? 'flex' : 'none';
  }
  
  // Show no results message if needed
  if (visibleOrders.length === 0) {
    container.innerHTML = `
      <div class="no-results">
        <i class="material-icons">search_off</i>
        <div>No orders found for "${escapeHtml(currentSearchQuery)}"</div>
        <div style="font-size: 13px; margin-top: 8px;">Try searching by customer name or order ID</div>
      </div>
    `;
    return;
  }
  
  // Render ONLY the matching orders
  visibleOrders.forEach(order => {
    const card = document.createElement('div');
    card.className = `order-card ${order.status === 'ready' ? 'ready-glow' : ''}`;
    card.style.cursor = 'pointer';
    
    const itemsList = (order.items || []).map(item => `${escapeHtml(item.name || 'Item')} x${escapeHtml(item.quantity ?? 1)}`).join(', ');
    
    const orderIdDisplay = `${order.order_number || order.id}`;
    const highlightedOrderId = highlightText(orderIdDisplay, currentSearchQuery);
    const highlightedCustomerName = highlightText(order.customer_name || '-', currentSearchQuery);
    
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:start;margin-bottom:12px;gap:12px;">
        <div>
          <div style="font-weight:600;font-size:16px;">Order #${highlightedOrderId}</div>
          <div style="font-size:14px;color:#666;">Queue: ${escapeHtml(order.queue_number ?? '-')}</div>
        </div>
        <div style="background:${getStatusColor(order.status)};color:white;padding:4px 12px;border-radius:4px;font-size:12px;font-weight:600;">
          ${escapeHtml(String(order.status || '').toUpperCase())}
        </div>
      </div>
      <div style="font-size:13px;color:#666;margin-bottom:8px;">
        <div><strong>Customer:</strong> ${highlightedCustomerName}</div>
        <div><strong>Email:</strong> ${escapeHtml(order.customer_email || '-')}</div>
        <div><strong>Items:</strong> ${itemsList || '-'}</div>
      </div>
      ${String(order.status || '').toLowerCase() === 'preparing' ? `
        <div class="order-preparation-countdown">
          <strong>Preparation countdown:</strong>
          <span data-countdown-order-id="${escapeHtml(order.id)}">--:--</span>
        </div>
      ` : ''}
      <div style="font-size:12px;color:#999;">
        Ordered: ${new Date(order.created_at).toLocaleString()}
      </div>
    `;
    
    card.addEventListener('click', () => showOrderDetails(order));
    container.appendChild(card);
  });
}

function getStatusColor(status) {
  const colors = {
    queued: '#E8A735',
    preparing: '#5E8C61',
    ready: '#6C8E6F',
    completed: '#808080',
    cancelled: '#B45454'
  };
  return colors[String(status || '').toLowerCase()] || '#999';
}

function showOrderDetails(order) {
  currentOrderId = order.id;

  if (!modal || !modalBody) return;

currentPaymentDetails = { ...(order.payment_details || {}) };

currentEstimatedMinutes =
  getEstimatedMinutesFromOrder(order);

currentEstimatedReadyAt =
  getEstimatedReadyAtFromOrder(order);

syncEstimatedMinutesDisplay(
  currentEstimatedMinutes
);
syncPreparationTimeControls(order);

  const itemsHtml = (order.items || []).map(item => `
    <div style="padding:10px 0;border-bottom:1px solid rgba(0,0,0,0.08);">
      <div style="font-weight:600;">${escapeHtml(item.name || 'Item')} x${escapeHtml(item.quantity ?? 1)}</div>
      <div style="font-size:12px;color:#666;">${escapeHtml(formatItemModifiers(item.options))}</div>
    </div>
  `).join('');

  modalBody.innerHTML = `
    <div style="display:grid;gap:10px;">
      <div><strong>Order:</strong> #${escapeHtml(order.order_number || order.id)}</div>
      <div><strong>Customer:</strong> ${escapeHtml(order.customer_name || '-')}</div>
      <div><strong>Email:</strong> ${escapeHtml(order.customer_email || '-')}</div>
      <div><strong>Phone:</strong> ${escapeHtml(order.customer_phone || '-')}</div>
      <div><strong>Status:</strong> ${escapeHtml(String(order.status || '-').toUpperCase())}</div>
      <div><strong>Estimated prep time:</strong> <span id="orderEstimatedMinutes">${currentEstimatedMinutes} mins</span></div>
      <div><strong>Pickup:</strong> ${escapeHtml(order.pickup_mode || '-')} ${order.pickup_time ? `(${escapeHtml(new Date(order.pickup_time).toLocaleString())})` : ''}</div>
    </div>
    <div style="margin-top:16px;">
      <h4 style="margin:0 0 8px;">Items</h4>
      ${itemsHtml || '<div style="color:#777;">No items</div>'}
    </div>
  `;

  setModalActionSelection(order.status);

  const status = String(order.status || '').toLowerCase();
  if (modalPreparingBtn) modalPreparingBtn.disabled = status !== 'queued';
  if (modalReadyBtn) modalReadyBtn.disabled = status !== 'preparing';
  if (modalCompletedBtn) modalCompletedBtn.disabled = status !== 'ready';

  modal.style.display = 'flex';
}

async function updateEstimatedMinutes(orderId, newMinutes) {
    const client = getSupabaseClient();

    if (!client) {
        showError('Supabase client is unavailable');
        return false;
    }

    const order = findStaffOrder(orderId);
    if (!order || String(order.status || '').toLowerCase() !== 'preparing') {
        if (order && String(order.id) === String(currentOrderId)) {
            syncPreparationTimeControls(order);
        }
        showToast('Preparation time can only be adjusted while an order is Preparing.');
        return false;
    }

    const parsedMinutes = Number(newMinutes);
    if (!Number.isInteger(parsedMinutes) || parsedMinutes < 0 || parsedMinutes > 240) {
        showError('Estimated preparation time must be between 0 and 240 minutes.');
        return false;
    }

    const normalizedMinutes = parsedMinutes;

    try {
        // This RPC performs the update with staff/admin authorization inside Postgres.
        // It also calculates estimated_ready_at using the database clock.
        const { error } = await client.rpc('set_order_estimated_minutes', {
            p_order_id: Number(orderId),
            p_minutes: normalizedMinutes
        });

        if (error) {
            throw error;
        }

        // Reload through the staff-only RPC so the database remains the
        // source of truth for estimated_minutes and estimated_ready_at.
        await loadOrdersFromSupabase();
        const refreshedOrder = [...activeOrders, ...scheduledOrders]
            .find(order => String(order.id) === String(orderId));

        if (!refreshedOrder) {
            throw new Error('The updated order could not be found after saving.');
        }
      // ==========================================
      // IMPORTANT: RESET WARNING STATE
      // ==========================================

      // A new estimated_ready_at means a new countdown.
      // Clear all previous warning/time-up states for this order.

      for (const key of preparationWarningOrders) {
          if (key.startsWith(`${orderId}-`)) {
              preparationWarningOrders.delete(key);
          }
      }

      for (const key of preparationTimeUpOrders) {
          if (key.startsWith(`${orderId}-`)) {
              preparationTimeUpOrders.delete(key);
          }
      }

      for (const key of dismissedPreparationWarningOrders) {
          if (key.startsWith(`${orderId}-`)) {
              dismissedPreparationWarningOrders.delete(key);
          }
      }

     currentStaffAlertOrderKey = null;
    currentStaffAlertOrderId = null;

        // Update current modal state
        currentEstimatedMinutes = Number(refreshedOrder.estimated_minutes);
        currentEstimatedReadyAt = refreshedOrder.estimated_ready_at;

        syncEstimatedMinutesDisplay(
            currentEstimatedMinutes
        );
        syncPreparationTimeControls(refreshedOrder);

       console.log(
    '[Staff Orders] Warning state reset for order:',
    orderId
);

        showToast(
            `Estimated prep time set to ${currentEstimatedMinutes} min${
                currentEstimatedMinutes === 1 ? '' : 's'
            }`
        );

        // ==========================================
        // CHECK WARNING IMMEDIATELY
        // ==========================================

        console.log(
            '[Staff Orders] Checking warning immediately after timer update...'
        );

        checkPreparationTimeWarnings();

        return true;

    } catch (error) {

        console.error(
            '[Staff Orders] Error updating estimated minutes:',
            error
        );

        showError(
            `Error updating estimated time: ${error.message}`
        );

        return false;
    }
}

async function increaseEstimatedMinutes() {
    if (currentOrderId == null) return;

    const order = getCurrentPreparingOrder();
    if (!order) {
        syncPreparationTimeControls(findStaffOrder(currentOrderId));
        showToast('Preparation time can only be adjusted while an order is Preparing.');
        return;
    }

    if (currentEstimatedMinutes >= 240) {
        showToast('Estimated prep time cannot exceed 240 minutes');
        return;
    }

    const newMinutes =
        currentEstimatedMinutes + 1;

    await updateEstimatedMinutes(
        currentOrderId,
        newMinutes
    );
}

async function decreaseEstimatedMinutes() {
    if (currentOrderId == null) return;

    const order = getCurrentPreparingOrder();
    if (!order) {
        syncPreparationTimeControls(findStaffOrder(currentOrderId));
        showToast('Preparation time can only be adjusted while an order is Preparing.');
        return;
    }

    if (currentEstimatedMinutes <= 0) {
        showToast('Estimated prep time cannot go below 0 minutes');
        return;
    }

    const newMinutes =
        currentEstimatedMinutes - 1;

    await updateEstimatedMinutes(
        currentOrderId,
        newMinutes
    );
}

function checkPreparationTimeWarnings() {
    const now = Date.now();

    const staffTimeAlert =
        document.getElementById('staffTimeAlert');

    const staffTimeAlertMessage =
        document.getElementById('staffTimeAlertMessage');

    const staffTimeAlertTitle =
        document.getElementById('staffTimeAlertTitle');

    const staffTimeAlertActions =
        document.getElementById('staffTimeAlertActions');

    const notificationBadge =
        document.getElementById('notificationBadge');

    if (!staffTimeAlert || !staffTimeAlertMessage) {
        return;
    }

    // =====================================================
    // FIND ALL ORDERS THAT NEED STAFF ATTENTION
    // =====================================================

    const alertOrders = [];

    activeOrders.forEach(order => {
        const status =
            String(order.status || '').toLowerCase();

        // Only monitor Preparing orders
        if (status !== 'preparing') {
            return;
        }

        // Order must have a countdown timestamp
        if (!order.estimated_ready_at) {
            return;
        }

        const readyTime =
            new Date(order.estimated_ready_at).getTime();

        if (!Number.isFinite(readyTime)) {
            return;
        }

        const remainingSeconds =
            Math.floor((readyTime - now) / 1000);

        const countdownKey =
            getPreparationCountdownKey(order);

        // =================================================
        // MORE THAN 1 MINUTE
        // =================================================

        if (remainingSeconds > 60) {
            preparationWarningOrders.delete(countdownKey);
            preparationTimeUpOrders.delete(countdownKey);
            dismissedPreparationWarningOrders.delete(
                countdownKey
            );

            return;
        }

        // =================================================
        // TIME IS UP — 0:00
        // =================================================

        if (remainingSeconds <= 0) {

            if (!preparationTimeUpOrders.has(countdownKey)) {

                preparationTimeUpOrders.add(
                    countdownKey
                );

                preparationWarningOrders.delete(
                    countdownKey
                );

                const orderNumber =
                    order.order_number || order.id;

                console.warn(
                    `[Staff Orders] Preparation time is up for order #${orderNumber}.`
                );

                showToast(
                    `Preparation time is up for order #${orderNumber}.`
                );
            }

            alertOrders.push({
                order: order,
                remainingSeconds: 0,
                countdownKey: countdownKey,
                alertType: 'time-up'
            });

            return;
        }

        // =================================================
        // 1 MINUTE WARNING
        // =================================================

        if (remainingSeconds <= 60) {

            if (!preparationWarningOrders.has(countdownKey)) {

                preparationWarningOrders.add(
                    countdownKey
                );

                const orderNumber =
                    order.order_number || order.id;

                console.warn(
                    `[Staff Orders] Order #${orderNumber} has 1 minute remaining.`
                );

                showToast(
                    `Order #${orderNumber} has 1 minute remaining.`
                );
            }

            alertOrders.push({
                order: order,
                remainingSeconds: remainingSeconds,
                countdownKey: countdownKey,
                alertType: 'warning'
            });
        }
    });

    // =====================================================
    // SORT
    // TIME-UP ORDERS FIRST
    // =====================================================

    alertOrders.sort((a, b) => {

        if (
            a.alertType === 'time-up' &&
            b.alertType !== 'time-up'
        ) {
            return -1;
        }

        if (
            a.alertType !== 'time-up' &&
            b.alertType === 'time-up'
        ) {
            return 1;
        }

        return (
            a.remainingSeconds -
            b.remainingSeconds
        );
    });

    // =====================================================
    // UPDATE NOTIFICATION BADGE
    // =====================================================

    const alertCount = alertOrders.length;

    if (notificationBadge) {

        if (alertCount > 0) {

            notificationBadge.textContent =
                String(alertCount);

            notificationBadge.style.display =
                'flex';

        } else {

            notificationBadge.textContent = '0';

            notificationBadge.style.display =
                'none';
        }
    }

    // =====================================================
    // NO ALERTS
    // =====================================================

    if (alertOrders.length === 0) {

        staffTimeAlert.style.display = 'none';

        staffTimeAlert.classList.remove('urgent');
        staffTimeAlert.classList.remove('time-up');

        if (staffTimeAlertActions) {
            staffTimeAlertActions.style.display =
                'none';
        }

        currentStaffAlertOrderKey = null;
        currentStaffAlertOrderId = null;

        return;
    }

    // =====================================================
    // FIND FIRST NON-DISMISSED ALERT
    // =====================================================

    const alertOrderData =
        alertOrders.find(
            item =>
                !dismissedPreparationWarningOrders.has(
                    item.countdownKey
                )
        );

    // If all alerts were dismissed,
    // hide the large alert but keep the badge.
    if (!alertOrderData) {

        staffTimeAlert.style.display = 'none';

        staffTimeAlert.classList.remove('urgent');
        staffTimeAlert.classList.remove('time-up');

        if (staffTimeAlertActions) {
            staffTimeAlertActions.style.display =
                'none';
        }

        currentStaffAlertOrderKey = null;
        currentStaffAlertOrderId = null;

        return;
    }

    const {
        order: alertOrder,
        remainingSeconds,
        countdownKey,
        alertType
    } = alertOrderData;

    currentStaffAlertOrderKey =
        countdownKey;

    currentStaffAlertOrderId =
        alertOrder.id;

    const queueNumber =
        alertOrder.queue_number != null
            ? `#${String(
                alertOrder.queue_number
            ).padStart(3, '0')}`
            : '-';

    const orderNumber =
        alertOrder.order_number ||
        alertOrder.id;

    // =====================================================
    // 0:00 — TIME IS UP
    // =====================================================

    if (alertType === 'time-up') {

        if (staffTimeAlertTitle) {
            staffTimeAlertTitle.textContent =
                'Preparation Time Is Up';
        }

        staffTimeAlertMessage.innerHTML = `
            <div class="staff-time-alert-queue">
                Queue ${queueNumber}
            </div>

            <div class="staff-time-alert-order">
                Order #${escapeHtml(
                    String(orderNumber)
                )}
                preparation time is up.
            </div>

            <div class="staff-time-alert-action-note">
                Staff action required.
            </div>
        `;

        if (staffTimeAlertActions) {
            staffTimeAlertActions.style.display =
                'flex';
        }

        staffTimeAlert.classList.remove('urgent');
        staffTimeAlert.classList.add('time-up');

        staffTimeAlert.style.display = 'flex';

        return;
    }

    // =====================================================
    // 1-MINUTE WARNING
    // =====================================================

    if (staffTimeAlertTitle) {
        staffTimeAlertTitle.textContent =
            'Order Almost Ready';
    }

    const remainingMinutes =
        Math.max(
            1,
            Math.ceil(
                remainingSeconds / 60
            )
        );

    const remainingText =
        remainingMinutes === 1
            ? '1 minute remaining'
            : `${remainingMinutes} minutes remaining`;

    staffTimeAlertMessage.innerHTML = `
        <div class="staff-time-alert-queue">
            Queue ${queueNumber}
        </div>

        <div class="staff-time-alert-order">
            Order #${escapeHtml(
                String(orderNumber)
            )}
            has ${remainingText}.
        </div>
    `;

    if (staffTimeAlertActions) {
        staffTimeAlertActions.style.display =
            'none';
    }

    staffTimeAlert.classList.remove('urgent');
    staffTimeAlert.classList.remove('time-up');

    staffTimeAlert.style.display = 'flex';
}


async function updateOrderStatus(orderId, newStatus) {
  const client = getSupabaseClient();

  if (!client) {
    showError('Supabase client is unavailable');
    return;
  }

  try {
    // The live RPC requires the status currently shown on the staff dashboard.
    // This prevents an outdated dashboard from overwriting a newer order status.
    const order = [...activeOrders, ...scheduledOrders]
      .find(item => String(item.id) === String(orderId));

    if (!order) {
      throw new Error('Order not found in the current staff order list. Please refresh and try again.');
    }

    const expectedCurrentStatus = String(order.status || '').toLowerCase();
    if (!expectedCurrentStatus) {
      throw new Error('The current order status is unavailable. Please refresh and try again.');
    }

    // 1. Update order status using the four-parameter, status-checked RPC.
    const { error } = await client.rpc('set_order_status', {
      p_order_id: orderId,
      p_status: newStatus,
      p_note: `Updated by staff to ${newStatus}`,
      p_expected_current_status: expectedCurrentStatus
    });

    if (error) {
      throw error;
    }

    // Starting preparation must also create the authoritative ready timestamp.
    // set_order_status changes status only; set_order_estimated_minutes sets
    // estimated_minutes and estimated_ready_at using the database clock.
    let preparationTimerError = null;
    if (newStatus === 'preparing') {
      const initialMinutes = getEstimatedMinutesFromOrder(order);
      const { error: timerError } = await client.rpc('set_order_estimated_minutes', {
        p_order_id: Number(orderId),
        p_minutes: initialMinutes
      });

      if (timerError) {
        preparationTimerError = timerError;
        console.error('[Staff Orders] Status changed, but countdown setup failed:', timerError);
      }
    }

    // 2. Send WhatsApp notification only when order is Ready
    if (newStatus === 'ready') {
      try {
        const { data: { session }, error: sessionError } =
          await client.auth.getSession();

        if (sessionError) {
          throw sessionError;
        }

        if (!session?.access_token) {
          throw new Error('Staff authentication session not found');
        }

        const apiBase = getStaffOrderManagementApiBaseUrl();
        const response = await fetch(
          `${apiBase}/admin-api/notifications/order-ready`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
              orderId: orderId
            })
          }
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error || 'WhatsApp notification failed');
        }

        console.log(
          '[WhatsApp] Notification sent successfully:',
          result
        );

        showToast('Order ready! WhatsApp notification sent.');

      } catch (notificationError) {
        console.error(
          '[WhatsApp] Notification error:',
          notificationError
        );

        showError(
          `Order updated, but WhatsApp notification failed: ${notificationError.message}`
        );
      }

    } else {
      showToast(`Order updated to ${newStatus}`);
    }

    // 3. Close modal and refresh staff orders
    closeModal();
    await loadOrdersFromSupabase();

    if (preparationTimerError) {
      showError(`Order moved to Preparing, but its countdown could not start: ${preparationTimerError.message}. Please use Add Time to set the preparation time.`);
    }

  } catch (error) {
    console.error('[Staff Orders] Error updating order:', error);
    showError(`Error updating order: ${error.message}`);
  }
}

function closeModal() {
  if (modal) {
    modal.style.display = 'none';
  }
}

function subscribeToRealtime() {
  const client = getSupabaseClient();
  if (!client) return;

  if (realtimeChannel) {
    client.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  realtimeChannel = client
    .channel('staff-orders-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
      loadOrdersFromSupabase().catch(error => showError(`Unable to refresh orders: ${error.message}`));
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, () => {
      loadOrdersFromSupabase().catch(error => showError(`Unable to refresh order items: ${error.message}`));
    })
    .subscribe();
}

function renderStaffIdentity() {
  const staffName = document.getElementById('staffName');
  const staffRole = document.getElementById('staffRole');

  if (staffName) {
    staffName.textContent = window.currentUser?.name || window.currentUser?.user_metadata?.full_name || window.currentUser?.email || 'Staff Member';
  }

  if (staffRole) {
    staffRole.textContent = String(window.currentUser?.role || 'staff').toLowerCase() === 'admin' ? 'Admin' : 'Barista';
  }
}

function renderAll() {
  renderScheduledOrders();
  renderActiveOrdersWithSearch();
}

async function initializeOrderManagement() {
  console.log('[Staff Orders] Initializing...');

  const client = getSupabaseClient();
  if (!client) {
    showError('Failed to initialize Supabase');
    return;
  }

  if (!(await waitForAllowedRole())) {
    window.location.replace('Login.html');
    return;
  }

  renderStaffIdentity();
  await loadOrdersFromSupabase();
  initializeSearch();
  subscribeToRealtime();
  updateClock();

  if (modalClose) {
    modalClose.addEventListener('click', closeModal);
  }

  if (modal) {
    modal.addEventListener('click', event => {
      if (event.target === modal) closeModal();
    });
  }

  if (modalReadyBtn) {
    modalReadyBtn.addEventListener('click', async () => {
      if (currentOrderId != null) {
        setModalActionSelection('ready');
        await updateOrderStatus(currentOrderId, 'ready');
      }
    });
  }

  if (modalPreparingBtn) {
    modalPreparingBtn.addEventListener('click', async () => {
      if (currentOrderId != null) {
        setModalActionSelection('preparing');
        await updateOrderStatus(currentOrderId, 'preparing');
      }
    });
  }

  if (modalCompletedBtn) {
    modalCompletedBtn.addEventListener('click', async () => {
      if (currentOrderId != null) {
        setModalActionSelection('completed');
        await updateOrderStatus(currentOrderId, 'completed');
      }
    });
  }

  if (modalTimeUp) {
    modalTimeUp.addEventListener('click', async () => {
      await increaseEstimatedMinutes();
    });
  }

  if (modalTimeDown) {
    modalTimeDown.addEventListener('click', async () => {
      await decreaseEstimatedMinutes();
    });
  }

  setInterval(updateClock, 1000);
  setInterval(checkPreparationTimeWarnings, 1000);
  updatePreparationCountdownDisplays();
  staffCountdownInterval = setInterval(updatePreparationCountdownDisplays, 1000);
}

const staffTimeAlertClose =
    document.getElementById('staffTimeAlertClose');
   
    const staffTimeAlertTitle =
    document.getElementById('staffTimeAlertTitle');

const staffTimeAlertActions =
    document.getElementById('staffTimeAlertActions');

const staffAlertAddTimeBtn =
    document.getElementById('staffAlertAddTimeBtn');

const staffAlertReadyBtn =
    document.getElementById('staffAlertReadyBtn');

if (staffTimeAlertClose) {

    staffTimeAlertClose.addEventListener('click', () => {

        const staffTimeAlert =
            document.getElementById('staffTimeAlert');

        const notificationBadge =
            document.getElementById('notificationBadge');

        // Remember which alert the staff dismissed
        if (currentStaffAlertOrderKey) {

            dismissedPreparationWarningOrders.add(
                currentStaffAlertOrderKey
            );
        }

        // Hide current alert
       if (staffTimeAlert) {
    staffTimeAlert.style.display = 'none';
    staffTimeAlert.classList.remove('urgent');
    staffTimeAlert.classList.remove('time-up');
}

        currentStaffAlertOrderKey = null;
        currentStaffAlertOrderId = null;

        // IMPORTANT:
        // Do NOT reset the badge here.
        // The badge must still show how many urgent orders exist.

        if (notificationBadge) {

            const urgentCount =
                activeOrders.filter(order => {

                    const status =
                        String(order.status || '').toLowerCase();

                    if (
                        status !== 'preparing' ||
                        !order.estimated_ready_at
                    ) {
                        return false;
                    }

                    const readyTime =
                        new Date(
                            order.estimated_ready_at
                        ).getTime();

                    if (!Number.isFinite(readyTime)) {
                        return false;
                    }

                     const remainingSeconds =
        Math.floor((readyTime - Date.now()) / 1000);

                  console.log('[WARNING TIMER]', {
                      order: order.order_number || order.id,
                      remainingSeconds: remainingSeconds,
                      remainingMinutes: (remainingSeconds / 60).toFixed(2)
                  });
                    return remainingSeconds <= 60;
                }).length;

            if (urgentCount > 0) {

                notificationBadge.textContent =
                    String(urgentCount);

                notificationBadge.style.display = 'flex';

            } else {

                notificationBadge.textContent = '0';
                notificationBadge.style.display = 'none';
            }
        }
    });
}
if (staffAlertAddTimeBtn) {
    staffAlertAddTimeBtn.addEventListener(
        'click',
        async () => {

            if (!currentStaffAlertOrderId) {
                return;
            }

            currentOrderId =
                currentStaffAlertOrderId;

            const order =
                activeOrders.find(
                    item =>
                        String(item.id) ===
                        String(currentStaffAlertOrderId)
                );

            if (order) {
                currentEstimatedMinutes =
                    getEstimatedMinutesFromOrder(order);
            }

            await increaseEstimatedMinutes();
        }
    );
}

if (staffAlertReadyBtn) {
    staffAlertReadyBtn.addEventListener(
        'click',
        async () => {

            if (!currentStaffAlertOrderId) {
                return;
            }

            const orderId =
                currentStaffAlertOrderId;

            // Hide alert immediately
            if (staffTimeAlertActions) {
                staffTimeAlertActions.style.display = 'none';
            }

            const staffTimeAlert =
                document.getElementById('staffTimeAlert');

            if (staffTimeAlert) {
                staffTimeAlert.style.display = 'none';
                staffTimeAlert.classList.remove('urgent');
                staffTimeAlert.classList.remove('time-up');
            }

            // Clear notification state
            preparationWarningOrders.forEach(key => {
                if (key.startsWith(`${orderId}-`)) {
                    preparationWarningOrders.delete(key);
                }
            });

            preparationTimeUpOrders.forEach(key => {
                if (key.startsWith(`${orderId}-`)) {
                    preparationTimeUpOrders.delete(key);
                }
            });

            dismissedPreparationWarningOrders.forEach(key => {
                if (key.startsWith(`${orderId}-`)) {
                    dismissedPreparationWarningOrders.delete(key);
                }
            });

            currentStaffAlertOrderId = null;
            currentStaffAlertOrderKey = null;

            // Change actual order status to Ready
            await updateOrderStatus(
                orderId,
                'ready'
            );
        }
    );
}

// =====================================================
// MULTIPLE ORDER NOTIFICATION PANEL
// =====================================================

// Get the notification bell
const notificationBell =
    document.getElementById('notificationBell');

// Get the notification panel
const staffNotificationPanel =
    document.getElementById(
        'staffNotificationPanel'
    );

// Get the notification list
const staffNotificationList =
    document.getElementById(
        'staffNotificationList'
    );

// Get the notification count text
const staffNotificationCount =
    document.getElementById(
        'staffNotificationCount'
    );

// Get the close button inside notification panel
const staffNotificationClose =
    document.getElementById(
        'staffNotificationClose'
    );


// =====================================================
// GET ALL ORDERS THAT NEED STAFF ATTENTION
// =====================================================

function getStaffAlertOrders() {

    const now = Date.now();

    const alertOrders = [];

    activeOrders.forEach(order => {

        const status =
            String(
                order.status || ''
            ).toLowerCase();


        // -------------------------------------------------
        // ONLY MONITOR PREPARING ORDERS
        // -------------------------------------------------

        if (status !== 'preparing') {
            return;
        }


        // -------------------------------------------------
        // ORDER MUST HAVE A COUNTDOWN
        // -------------------------------------------------

        if (!order.estimated_ready_at) {
            return;
        }


        const readyTime =
            new Date(
                order.estimated_ready_at
            ).getTime();


        if (!Number.isFinite(readyTime)) {
            return;
        }


        // -------------------------------------------------
        // CALCULATE REMAINING TIME
        // -------------------------------------------------

        const remainingSeconds =
            Math.floor(
                (readyTime - now) / 1000
            );


        // -------------------------------------------------
        // ONLY SHOW:
        // 1 MINUTE OR LESS
        // OR
        // 0:00 / TIME UP
        // -------------------------------------------------

        if (remainingSeconds <= 60) {

            alertOrders.push({

                order: order,

                remainingSeconds:
                    Math.max(
                        0,
                        remainingSeconds
                    ),

                alertType:
                    remainingSeconds <= 0
                        ? 'time-up'
                        : 'warning'

            });

        }

    });


    // =====================================================
    // SORT ORDERS
    // TIME-UP ORDERS FIRST
    // =====================================================

    alertOrders.sort((a, b) => {

        // Time-up first
        if (
            a.alertType === 'time-up' &&
            b.alertType !== 'time-up'
        ) {
            return -1;
        }

        if (
            a.alertType !== 'time-up' &&
            b.alertType === 'time-up'
        ) {
            return 1;
        }


        // If both are the same type,
        // show the soonest order first
        return (
            a.remainingSeconds -
            b.remainingSeconds
        );

    });


    return alertOrders;
}


// =====================================================
// RENDER ALL NOTIFICATIONS
// =====================================================

function renderStaffNotificationPanel() {

    // Make sure the list exists
    if (!staffNotificationList) {
        return;
    }


    // Get all urgent orders
    const alertOrders =
        getStaffAlertOrders();


    // =================================================
    // UPDATE PANEL COUNT
    // =================================================

    if (staffNotificationCount) {

        staffNotificationCount.textContent =
            `${alertOrders.length} ${
                alertOrders.length === 1
                    ? 'order'
                    : 'orders'
            }`;

    }


    // =================================================
    // NO ORDERS
    // =================================================

    if (alertOrders.length === 0) {

        staffNotificationList.innerHTML = `
            <div class="staff-notification-empty">
                No orders require attention.
            </div>
        `;

        return;
    }


    // =================================================
    // DISPLAY ALL ORDERS
    // =================================================

    staffNotificationList.innerHTML =
        alertOrders.map(item => {

            const order =
                item.order;


            const orderId =
                String(order.id);


            const orderNumber =
                order.order_number ||
                order.id;


            const queueNumber =
                order.queue_number != null
                    ? `#${String(
                        order.queue_number
                    ).padStart(3, '0')}`
                    : '-';


            const isTimeUp =
                item.remainingSeconds <= 0;


            // -----------------------------------------
            // CREATE ONE NOTIFICATION CARD
            // -----------------------------------------

            return `
                <div
                    class="staff-notification-item"
                    data-order-id="${escapeHtml(
                        orderId
                    )}"
                >

                    <!-- Order number + status -->
                    <div
                        class="staff-notification-item-header"
                    >

                        <span
                            class="staff-notification-order"
                        >
                            Order #${escapeHtml(
                                String(orderNumber)
                            )}
                        </span>


                        <span
                            class="staff-notification-status"
                        >
                            ${
                                isTimeUp
                                    ? 'TIME UP'
                                    : '1 MIN LEFT'
                            }
                        </span>

                    </div>


                    <!-- Queue number -->
                    <div
                        class="staff-notification-queue"
                    >
                        Queue ${queueNumber}
                    </div>


                    <!-- Message -->
                    <div
                        class="staff-notification-message"
                    >

                        ${
                            isTimeUp
                                ? 'Preparation time has ended.'
                                : 'Preparation time is almost complete.'
                        }

                    </div>


                    <!-- Buttons -->
                    <div
                        class="staff-notification-actions"
                    >

                        <!-- Add Time -->
                        <button
                            type="button"
                            class="
                                staff-notification-action-btn
                                staff-notification-add-time
                            "
                            data-action="add-time"
                            data-order-id="${escapeHtml(
                                orderId
                            )}"
                        >
                            + Add Time
                        </button>


                        <!-- Mark Ready -->
                        ${
                            isTimeUp
                                ? `
                                    <button
                                        type="button"
                                        class="
                                            staff-notification-action-btn
                                            staff-notification-ready
                                        "
                                        data-action="ready"
                                        data-order-id="${escapeHtml(
                                            orderId
                                        )}"
                                    >
                                        ✓ Mark Ready
                                    </button>
                                `
                                : ''
                        }

                    </div>

                </div>
            `;

        }).join('');
}


// =====================================================
// OPEN NOTIFICATION PANEL
// =====================================================

function openStaffNotificationPanel() {

    if (!staffNotificationPanel) {
        return;
    }


    // Refresh the orders first
    renderStaffNotificationPanel();


    // Show panel
    staffNotificationPanel.style.display =
        'block';
}


// =====================================================
// CLOSE NOTIFICATION PANEL
// =====================================================

function closeStaffNotificationPanel() {

    if (!staffNotificationPanel) {
        return;
    }


    staffNotificationPanel.style.display =
        'none';
}


// =====================================================
// CLICK NOTIFICATION BELL
// =====================================================

if (notificationBell) {

    notificationBell.addEventListener(
        'click',
        event => {

            // Prevent click from triggering
            // other header elements
            event.stopPropagation();


            // If panel is already open,
            // close it
            if (
                staffNotificationPanel &&
                staffNotificationPanel.style.display ===
                    'block'
            ) {

                closeStaffNotificationPanel();

            }

            // Otherwise open it
            else {

                openStaffNotificationPanel();

            }

        }
    );

}


// =====================================================
// CLOSE BUTTON
// =====================================================

if (staffNotificationClose) {

    staffNotificationClose.addEventListener(
        'click',
        event => {

            event.stopPropagation();

            closeStaffNotificationPanel();

        }
    );

}


// =====================================================
// ADD TIME / MARK READY
// =====================================================

if (staffNotificationList) {

    staffNotificationList.addEventListener(
        'click',
        async event => {

            // Find the button that was clicked
            const button =
                event.target.closest(
                    '[data-action]'
                );


            // If user clicked somewhere else,
            // do nothing
            if (!button) {
                return;
            }


            // Get order ID
            const orderId =
                button.dataset.orderId;


            // Get requested action
            const action =
                button.dataset.action;


            if (!orderId) {
                return;
            }


            // Find the order in activeOrders
            const order =
                activeOrders.find(
                    item =>
                        String(item.id) ===
                        String(orderId)
                );


            if (!order) {
                return;
            }


            // =================================================
            // ADD TIME
            // =================================================

            if (action === 'add-time') {

                // Set current order
                // to the selected notification
                currentOrderId =
                    order.id;


                // Get its current preparation time
                currentEstimatedMinutes =
                    getEstimatedMinutesFromOrder(
                        order
                    );


                // Add 1 minute
                await increaseEstimatedMinutes();


                // Refresh notification list
                renderStaffNotificationPanel();


                return;
            }


            // =================================================
            // MARK READY
            // =================================================

            if (action === 'ready') {

                // Change this specific order
                // to Ready
                await updateOrderStatus(
                    order.id,
                    'ready'
                );


                // Refresh notification list
                renderStaffNotificationPanel();


                return;
            }

        }
    );

}

document.addEventListener('DOMContentLoaded', () => {
  initializeOrderManagement().catch(error => {
    console.error('[Staff Orders] Initialization failed:', error);
    showError(error.message || 'Failed to initialize order management');
  });
});