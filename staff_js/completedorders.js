let completedOrdersClient = null;
let completedOrders = [];
let completedHistoryByOrderId = new Map();
let currentCompletedSearch = '';
let currentDateFilter = 'all';
let currentOrderTypeFilter = 'all';
let currentCompletedPage = 1;
let searchTimer = null;
let realtimeChannel = null;

const completedOrdersModal = document.getElementById('completedOrderModal');
const completedOrdersModalBody = document.getElementById('modalBody');
const completedOrdersModalClose = document.getElementById('modalClose');

function getSupabaseClient() {
    if (completedOrdersClient) {
        return completedOrdersClient;
    }

    if (window.supabase && typeof window.supabase.from === 'function') {
        completedOrdersClient = window.supabase;
        return completedOrdersClient;
    }

    if (window.supabaseClient && typeof window.supabaseClient.from === 'function') {
        completedOrdersClient = window.supabaseClient;
        return completedOrdersClient;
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
            console.warn('[Staff Completed Orders] Auth ready wait failed:', error.message);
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
            console.warn('[Staff Completed Orders] Failed to restore auth session:', error.message);
        }
    }

    return isAllowedRole();
}

function showError(message) {
    console.error('[Staff Completed Orders]', message);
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
        background: #1e3f16;
        color: white;
        padding: 12px 16px;
        border-radius: 999px;
        z-index: 9999;
        box-shadow: 0 10px 24px rgba(0,0,0,0.18);
    `;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2400);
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

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatCurrency(value) {
    const amount = Number(value || 0);
    return `RM ${amount.toFixed(2)}`;
}

function formatDateTime(value) {
    if (!value) return '-';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

function toLocalDateKey(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getStartOfWeek(date = new Date()) {
    const start = new Date(date);
    const day = start.getDay();
    const offset = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - offset);
    start.setHours(0, 0, 0, 0);
    return start;
}

function getEndOfDay(date) {
    const end = new Date(date);
    end.setHours(23, 59, 59, 999);
    return end;
}

function getCustomerNotes(order, historyEntry) {
    return order?.payment_details?.notes
        || order?.payment_details?.note
        || order?.notes
        || historyEntry?.note
        || '-';
}

function getCustomizations(item) {
    const options = item?.options || {};
    const parts = [];

    if (options.temperature) parts.push(options.temperature);
    if (options.milk) parts.push(options.milk);
    if (Array.isArray(options.addons) && options.addons.length > 0) {
        parts.push(`Add-ons: ${options.addons.join(', ')}`);
    }
    if (options.notes) parts.push(`Item note: ${options.notes}`);

    return parts.length > 0 ? parts.join(' • ') : 'No customizations';
}

function getOrderCompletedAt(order) {
    const historyEntry = completedHistoryByOrderId.get(String(order.id));
    return historyEntry?.created_at || order.completed_at || order.updated_at || order.created_at;
}

function getItemSummary(order) {
    const items = Array.isArray(order.items) ? order.items : [];
    if (items.length === 0) return '-';

    return items.map(item => `${item.name} x${item.quantity}`).join(', ');
}

function getCompletedOrderSearchText(order) {
    const orderId = String(order.order_number || order.id || '').toLowerCase();
    const customerName = String(order.customer_name || '').toLowerCase();
    return `${orderId} ${customerName}`;
}

function isWithinDateFilter(order, filterKey) {
    if (filterKey === 'all') return true;

    const completedAt = getOrderCompletedAt(order);
    const completedDate = completedAt ? new Date(completedAt) : null;
    if (!completedDate || Number.isNaN(completedDate.getTime())) return false;

    const todayKey = toLocalDateKey(new Date());
    const completedKey = toLocalDateKey(completedDate);

    if (filterKey === 'today') {
        return completedKey === todayKey;
    }

    if (filterKey === 'yesterday') {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        return completedKey === toLocalDateKey(yesterday);
    }

    if (filterKey === 'week') {
        const startOfWeek = getStartOfWeek();
        return completedDate >= startOfWeek && completedDate <= getEndOfDay(new Date());
    }

    return true;
}

function getCompletedOrderType(order) {
    const pickupMode = String(order.pickup_mode || '').trim().toLowerCase();
    if (pickupMode === 'asap' || pickupMode === 'as soon as possible' || pickupMode === 'immediate') return 'asap';
    if (pickupMode === 'scheduled' || pickupMode === 'schedule') return 'scheduled';

    // Older completed orders may not have pickup_mode populated.
    // Use pickup_time only as a fallback when it clearly represents a scheduled pickup.
    if (order.pickup_time && String(order.pickup_time).trim()) return 'scheduled';
    return 'asap';
}

function filterCompletedOrders() {
    const query = currentCompletedSearch.trim().toLowerCase();

    return completedOrders.filter(order => {
        const matchesSearch = !query || getCompletedOrderSearchText(order).includes(query);
        const matchesDate = isWithinDateFilter(order, currentDateFilter);
        const matchesOrderType = currentOrderTypeFilter === 'all' || getCompletedOrderType(order) === currentOrderTypeFilter;
        return matchesSearch && matchesDate && matchesOrderType;
    });
}

function updateResultsCount(filteredOrders) {
    const resultsCount = document.getElementById('resultsCount');
    if (!resultsCount) return;

    const total = completedOrders.length;
    const visible = filteredOrders.length;

    if (total === 0) {
        resultsCount.textContent = '0 completed orders';
        return;
    }

    if (currentCompletedSearch.trim() || currentDateFilter !== 'all' || currentOrderTypeFilter !== 'all') {
        resultsCount.textContent = `${visible} of ${total} completed orders`;
        return;
    }

    resultsCount.textContent = `${total} completed orders`;
}

function renderTable() {
    const tbody = document.getElementById('completedOrdersTableBody');
    const pagination = document.getElementById('completedOrdersPagination');
    if (!tbody) return;

    const filteredOrders = filterCompletedOrders();
    updateResultsCount(filteredOrders);

    const pageSize = 15;
    const pageCount = Math.max(1, Math.ceil(filteredOrders.length / pageSize));
    currentCompletedPage = Math.min(currentCompletedPage, pageCount);
    const startIndex = (currentCompletedPage - 1) * pageSize;
    const pageOrders = filteredOrders.slice(startIndex, startIndex + pageSize);

    tbody.innerHTML = '';
    if (filteredOrders.length === 0) {
        tbody.innerHTML = '<tr class="empty-row"><td colspan="6">No completed orders found. Try changing your search or date filter.</td></tr>';
    } else {
        pageOrders.forEach(order => {
            const row = document.createElement('tr');
            const completedTime = getOrderCompletedAt(order);
            row.innerHTML = `
                <td class="queue-number-cell"><strong>#${escapeHtml(order.order_number || order.queue_number || order.id || '-')}</strong></td>
                <td class="customer-name-cell"><strong>${escapeHtml(order.customer_name || '-')}</strong></td>
                <td class="items-cell"><span>${escapeHtml(getItemSummary(order))}</span></td>
                <td class="price-cell"><strong>${escapeHtml(formatCurrency(order.total ?? (Number(order.subtotal || 0) + Number(order.tax || 0))))}</strong></td>
                <td class="time-cell"><strong>${escapeHtml(formatDateTime(completedTime))}</strong></td>
                <td><button class="view-details-btn" data-order-id="${escapeHtml(order.id)}">View Details</button></td>
            `;
            tbody.appendChild(row);
        });
    }

    tbody.querySelectorAll('.view-details-btn').forEach(button => {
        button.addEventListener('click', () => {
            const order = completedOrders.find(item => String(item.id) === String(button.dataset.orderId));
            if (order) openOrderModal(order);
        });
    });

    if (pagination) {
        if (filteredOrders.length <= pageSize) {
            pagination.replaceChildren();
            pagination.hidden = true;
        } else {
            pagination.hidden = false;
            const summary = document.createElement('span');
            summary.className = 'staff-order-pagination-summary';
            summary.textContent = `Showing ${startIndex + 1}–${Math.min(startIndex + pageSize, filteredOrders.length)} of ${filteredOrders.length}`;

            const controls = document.createElement('div');
            controls.className = 'staff-order-pagination-controls';
            const previous = document.createElement('button');
            previous.type = 'button';
            previous.textContent = 'Previous';
            previous.disabled = currentCompletedPage <= 1;
            previous.addEventListener('click', () => { currentCompletedPage--; renderTable(); });
            const pageLabel = document.createElement('span');
            pageLabel.textContent = `Page ${currentCompletedPage} of ${pageCount}`;
            const next = document.createElement('button');
            next.type = 'button';
            next.textContent = 'Next';
            next.disabled = currentCompletedPage >= pageCount;
            next.addEventListener('click', () => { currentCompletedPage++; renderTable(); });
            controls.append(previous, pageLabel, next);
            pagination.replaceChildren(summary, controls);
        }
    }
}
function renderCustomizationsList(order) {
    const items = Array.isArray(order.items) ? order.items : [];
    if (items.length === 0) {
        return '<div class="detail-item"><div class="detail-item-title">No items</div><div class="detail-item-meta">No completed items were loaded for this order.</div></div>';
    }

    return items.map(item => `
        <div class="detail-item">
            <div class="detail-item-title">${escapeHtml(item.name)} x${escapeHtml(item.quantity)}</div>
            <div class="detail-item-meta">${escapeHtml(getCustomizations(item))}</div>
        </div>
    `).join('');
}

function openOrderModal(order) {
    if (!completedOrdersModal || !completedOrdersModalBody) return;

    const completedTime = getOrderCompletedAt(order);
    const historyEntry = completedHistoryByOrderId.get(String(order.id));
    const notes = getCustomerNotes(order, historyEntry);
    const totalPrice = formatCurrency(order.total ?? (Number(order.subtotal || 0) + Number(order.tax || 0)));

    completedOrdersModalBody.innerHTML = `
        <div class="detail-grid">
            <div class="detail-card">
                <span class="detail-label">Order ID</span>
                <div class="detail-value">#${escapeHtml(order.order_number || order.id)}</div>
            </div>
            <div class="detail-card">
                <span class="detail-label">Customer Name</span>
                <div class="detail-value">${escapeHtml(order.customer_name || '-')}</div>
            </div>
            <div class="detail-card">
                <span class="detail-label">Total Price</span>
                <div class="detail-value">${escapeHtml(totalPrice)}</div>
            </div>
            <div class="detail-card">
                <span class="detail-label">Time Ordered</span>
                <div class="detail-value">${escapeHtml(formatDateTime(order.created_at))}</div>
            </div>
            <div class="detail-card">
                <span class="detail-label">Time Completed</span>
                <div class="detail-value">${escapeHtml(formatDateTime(completedTime))}</div>
            </div>
        </div>

        <div class="detail-section">
            <h4>Ordered Items</h4>
            <div class="detail-items">
                ${renderCustomizationsList(order)}
            </div>
        </div>

        <div class="detail-section">
            <h4>Notes</h4>
            <div class="detail-note">${escapeHtml(notes)}</div>
        </div>
    `;

    completedOrdersModal.classList.add('active');
    completedOrdersModal.setAttribute('aria-hidden', 'false');
}

function closeOrderModal() {
    if (!completedOrdersModal) return;
    completedOrdersModal.classList.remove('active');
    completedOrdersModal.setAttribute('aria-hidden', 'true');
}

function setupInteractions() {
    document.querySelectorAll('[data-orders-tab]').forEach(tab => {
        tab.addEventListener('click', () => {
            const selected = tab.dataset.ordersTab;
            document.querySelectorAll('[data-orders-tab]').forEach(button => {
                const active = button === tab;
                button.classList.toggle('is-active', active);
                button.setAttribute('aria-selected', String(active));
            });
            document.querySelectorAll('[data-orders-panel]').forEach(panel => {
                const active = panel.dataset.ordersPanel === selected;
                panel.classList.toggle('is-active', active);
                panel.hidden = !active;
            });
        });
    });

    const searchInput = document.getElementById('completedOrderSearchInput');
    const clearBtn = document.getElementById('clearSearchBtn');
    const dateFilter = document.getElementById('completedOrderDateFilter');
    const orderTypeFilter = document.getElementById('completedOrderTypeFilter');

    if (searchInput) {
        searchInput.addEventListener('input', event => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => {
                currentCompletedSearch = event.target.value || '';
                currentCompletedPage = 1;
                renderTable();
            }, 220);
        });
    }

    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            if (searchInput) searchInput.value = '';
            if (dateFilter) dateFilter.value = 'all';
            if (orderTypeFilter) orderTypeFilter.value = 'all';
            currentCompletedSearch = '';
            currentDateFilter = 'all';
            currentOrderTypeFilter = 'all';
            currentCompletedPage = 1;
            renderTable();
            searchInput?.focus();
        });
    }

    if (dateFilter) {
        dateFilter.addEventListener('change', event => {
            currentDateFilter = event.target.value || 'all';
            currentCompletedPage = 1;
            renderTable();
        });
    }

    if (orderTypeFilter) {
        orderTypeFilter.addEventListener('change', event => {
            currentOrderTypeFilter = event.target.value || 'all';
            currentCompletedPage = 1;
            renderTable();
        });
    }

    if (completedOrdersModalClose) {
        completedOrdersModalClose.addEventListener('click', closeOrderModal);
    }

    if (completedOrdersModal) {
        completedOrdersModal.addEventListener('click', event => {
            if (event.target === completedOrdersModal) {
                closeOrderModal();
            }
        });
    }

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            closeOrderModal();
        }
    });
}

async function loadCompletedOrders() {
    const client = getSupabaseClient();
    if (!client) {
        throw new Error('Supabase client is unavailable');
    }

    const { data: orderRows, error: orderError } = await client
        .from('orders')
        .select('id, order_number, queue_number, customer_name, subtotal, tax, total, payment_details, pickup_mode, pickup_time, status, created_by, updated_by, created_at, updated_at')
        .eq('status', 'completed')
        .order('updated_at', { ascending: false });

    if (orderError) {
        throw orderError;
    }

    const orders = Array.isArray(orderRows) ? orderRows : [];
    const orderIds = orders.map(order => order.id);

    const [itemsResult, historyResult] = await Promise.all([
        orderIds.length
            ? client.from('order_items').select('order_id, name, quantity, options, unit_price, line_total').in('order_id', orderIds)
            : Promise.resolve({ data: [], error: null }),
        orderIds.length
            ? client.from('order_status_history').select('order_id, status, note, changed_by, created_at').eq('status', 'completed').in('order_id', orderIds).order('created_at', { ascending: false })
            : Promise.resolve({ data: [], error: null })
    ]);

    if (itemsResult.error) {
        throw itemsResult.error;
    }

    if (historyResult.error) {
        throw historyResult.error;
    }

    const itemsByOrderId = new Map();
    (itemsResult.data || []).forEach(item => {
        const current = itemsByOrderId.get(String(item.order_id)) || [];
        current.push(item);
        itemsByOrderId.set(String(item.order_id), current);
    });

    completedHistoryByOrderId = new Map();
    (historyResult.data || []).forEach(historyEntry => {
        const key = String(historyEntry.order_id);
        if (!completedHistoryByOrderId.has(key)) {
            completedHistoryByOrderId.set(key, historyEntry);
        }
    });

    completedOrders = orders.map(order => ({
        ...order,
        items: itemsByOrderId.get(String(order.id)) || []
    }));

    completedOrders.sort((left, right) => {
        const leftTime = new Date(getOrderCompletedAt(left) || 0).getTime();
        const rightTime = new Date(getOrderCompletedAt(right) || 0).getTime();
        return rightTime - leftTime;
    });

    renderTable();
}

function subscribeToRealtime() {
    const client = getSupabaseClient();
    if (!client) return;

    if (realtimeChannel) {
        client.removeChannel(realtimeChannel);
        realtimeChannel = null;
    }

    realtimeChannel = client
        .channel('staff-completed-orders-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => loadCompletedOrders())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, () => loadCompletedOrders())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'order_status_history' }, () => loadCompletedOrders())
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

async function initializeCompletedOrdersPage() {
    const client = getSupabaseClient();
    if (!client) {
        showError('Failed to initialize Supabase');
        return;
    }

    if (!(await waitForAllowedRole())) {
        showError('Access denied: You need a staff account to view this page');
        return;
    }

    renderStaffIdentity();
    setupInteractions();
    await loadCompletedOrders();
    subscribeToRealtime();
    updateClock();

    setInterval(updateClock, 1000);
}

document.addEventListener('DOMContentLoaded', () => {
    initializeCompletedOrdersPage().catch(error => {
        console.error('[Staff Completed Orders] Initialization failed:', error);
        showError(error.message || 'Failed to load completed orders');
    });
});