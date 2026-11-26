// M Coffee Admin - live Supabase customer management
// Customer spend metrics are based only on paid + completed orders.

let customers = [];
let expandedCustomerKey = null;
let expandedCustomerOrders = [];
let currentPage = 1;
const pageSize = 12;
let totalPages = 0;
let totalCount = 0;
let searchRefreshTimeout = null;
let customerRefreshTimeout = null;
let customersRealtimeChannel = null;
let customerLoadPromise = null;
let customerLoadQueued = false;
let customerOrdersRequestId = 0;
let customerOrdersLoadPromise = null;
let customerOrdersRefreshQueued = false;

function getSupabaseClient() {
  return window.supabaseClient && typeof window.supabaseClient.rpc === 'function' ? window.supabaseClient : null;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatCustomerDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuching' });
}

function formatCustomerDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString('en-MY', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kuching'
  });
}

function toFiniteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function formatCustomerMoney(value) {
  return `RM ${toFiniteNumber(value).toFixed(2)}`;
}

function initialsFor(name) {
  return String(name || '?').split(' ').map(part => part[0]).slice(0, 2).join('').toUpperCase();
}

function getCustomerDateRange() {
  const startValue = document.getElementById('cust-start-date')?.value || '';
  const endValue = document.getElementById('cust-end-date')?.value || '';
  if ((startValue && !/^\d{4}-\d{2}-\d{2}$/.test(startValue)) || (endValue && !/^\d{4}-\d{2}-\d{2}$/.test(endValue))) {
    return { error: 'Enter valid activity dates.' };
  }
  if (startValue && endValue && startValue > endValue) {
    return { error: 'The activity start date must not be after the end date.' };
  }
  return {
    startDate: startValue ? `${startValue}T00:00:00+08:00` : null,
    endDate: endValue ? `${endValue}T23:59:59.999+08:00` : null
  };
}

function setCustomerFilterError(message = '') {
  const errorElement = document.getElementById('cust-filter-error');
  if (!errorElement) return;
  errorElement.textContent = message;
  errorElement.hidden = !message;
}

function getCustomerFilters() {
  return {
    search: document.getElementById('cust-search')?.value.trim() || '',
    segment: document.getElementById('cust-segment')?.value || 'all',
    sort: document.getElementById('cust-sort')?.value || 'recent'
  };
}

async function requestCustomers(client, params) {
  return client.rpc('get_admin_customers_with_bulk', params);
}

async function loadCustomers() {
  if (customerLoadPromise) {
    customerLoadQueued = true;
    return customerLoadPromise;
  }

  customerLoadPromise = (async () => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase client is unavailable');
    const dateRange = getCustomerDateRange();
    if (dateRange.error) {
      setCustomerFilterError(dateRange.error);
      customers = [];
      totalCount = 0;
      totalPages = 0;
      document.getElementById('customers-pagination').innerHTML = '';
      document.getElementById('total-customers').textContent = '—';
      document.getElementById('total-orders-kpi').textContent = '—';
      document.getElementById('total-revenue-kpi').textContent = '—';
      renderCustomers();
      return;
    }

    setCustomerFilterError();
    const filters = getCustomerFilters();
    const { data, error } = await requestCustomers(client, {
      p_page: currentPage,
      p_page_size: pageSize,
      p_search: filters.search || null,
      p_start_date: dateRange.startDate,
      p_end_date: dateRange.endDate,
      p_segment: filters.segment,
      p_sort_by: filters.sort
    });
    if (error) throw error;

    const result = data && !Array.isArray(data) ? data : { customers: [] };
    totalCount = Number(result.total_count || 0);
    totalPages = Number(result.total_pages || 0);
    if (totalPages > 0 && currentPage > totalPages) {
      currentPage = totalPages;
      customerLoadQueued = true;
      return;
    }
    if (totalPages === 0) currentPage = 1;

    customers = Array.isArray(result.customers) ? result.customers : [];
    // All three KPI cards follow the active search, date range and segment.
    document.getElementById('total-customers').textContent = totalCount;
    document.getElementById('total-orders-kpi').textContent = toFiniteNumber(result.total_orders);
    document.getElementById('total-revenue-kpi').textContent = formatCustomerMoney(result.total_revenue);

    if (expandedCustomerKey && !customers.some(row => row.customer_key === expandedCustomerKey)) {
      expandedCustomerKey = null;
      expandedCustomerOrders = [];
      customerOrdersRequestId++;
    }
    renderCustomers();
    renderPagination();
  })();

  try {
    await customerLoadPromise;
  } finally {
    customerLoadPromise = null;
    if (customerLoadQueued) {
      customerLoadQueued = false;
      await loadCustomers();
    }
  }
}

function renderCustomers() {
  const tbody = document.getElementById('customers-tbody');
  if (!customers.length) {
    tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-icon"><i class="fas fa-user"></i></div><div class="empty-title">No customers found</div><div class="empty-desc">Try changing your search, dates or segment.</div></div></td></tr>';
    return;
  }

  tbody.innerHTML = customers.map(customer => {
    const isOpen = expandedCustomerKey === customer.customer_key;
    const customerKey = escapeHtml(customer.customer_key);
    const segmentLabel = customer.segment === 'frequent' ? 'Frequent' : customer.segment === 'one-time' ? 'One-Time' : customer.segment === 'inactive' ? 'Inactive' : 'Customer';
    return `<tr>
      <td style="padding:10px 16px;width:40px;"><button class="expand-btn ${isOpen ? 'open' : ''}" data-customer-key="${customerKey}" aria-label="Toggle order history"><i class="fas fa-chevron-down"></i></button></td>
      <td><div style="display:flex;align-items:center;gap:10px;"><div class="cust-avatar">${escapeHtml(initialsFor(customer.name))}</div><div><span style="font-weight:600;color:var(--text-primary);">${escapeHtml(customer.name || '-')}</span><div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(customer.email || '-')}</div><div style="font-size:0.68rem;color:var(--green-accent);">${segmentLabel}</div></div></div></td>
      <td><i class="fas fa-phone" style="font-size:0.7rem;margin-right:5px;color:var(--text-muted);"></i>${escapeHtml(customer.phone || '-')}</td>
      <td><strong style="color:var(--text-primary);">${toFiniteNumber(customer.order_count)}</strong></td>
      <td style="color:var(--green-accent);font-weight:700;">${formatCustomerMoney(customer.total_spent)}</td>
      <td>${formatCustomerDate(customer.last_order_at)}</td>
      <td><button class="btn btn-ghost btn-sm" data-customer-key="${customerKey}"><i class="fas fa-history"></i> Orders</button></td>
    </tr>${isOpen ? `<tr class="expand-row"><td colspan="7"><div class="expand-inner" data-customer-orders="${customerKey}">${renderCustomerOrderHistory(expandedCustomerOrders, true)}</div></td></tr>` : ''}`;
  }).join('');

  tbody.querySelectorAll('[data-customer-key]').forEach(button => {
    button.addEventListener('click', () => toggleCustomer(button.dataset.customerKey));
  });

  if (expandedCustomerKey) refreshExpandedCustomerOrders(expandedCustomerKey);
}

function getItemVariant(item) {
  const options = item?.options && typeof item.options === 'object' ? item.options : {};
  const variant = options.temperature || options.variant || options.drink_type || '';
  return String(variant || '').trim();
}

function getDisplayItemName(item) {
  const name = String(item?.name || 'Menu item');
  const variant = getItemVariant(item);
  return variant && !name.toLowerCase().includes(variant.toLowerCase()) ? `${name} — ${variant}` : name;
}

function getFavoriteItem(orders) {
  const counts = new Map();
  (Array.isArray(orders) ? orders : []).forEach(order => {
    if (order.status !== 'completed' || String(order.payment_status || '').toLowerCase() !== 'paid') return;
    (Array.isArray(order.items) ? order.items : []).forEach(item => {
      const name = getDisplayItemName(item);
      counts.set(name, (counts.get(name) || 0) + Math.max(0, toFiniteNumber(item.quantity)));
    });
  });
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || null;
}

function renderCustomerOrderHistory(orders, loading = false) {
  if (loading && !orders.length) return '<div class="section-label" style="padding:10px 0 6px;">Loading customer order history...</div>';
  if (!orders.length) return '<div class="section-label" style="padding:10px 0 6px;">Customer Order History (0)</div><div style="color:var(--text-muted);font-size:0.8rem;">No orders found.</div>';

  const favorite = getFavoriteItem(orders);
  const rows = orders.map(order => {
    const status = String(order.status || 'unknown');
    const paymentStatus = String(order.payment_status || 'unknown').toLowerCase();
    const paid = paymentStatus === 'paid';
    const items = (Array.isArray(order.items) ? order.items : []).map(item => {
      const variant = getItemVariant(item);
      return `<div style="margin-bottom:3px;"><strong>${escapeHtml(getDisplayItemName(item))}</strong> × ${toFiniteNumber(item.quantity)}<div style="font-size:0.7rem;color:var(--text-muted);">${variant ? escapeHtml(variant) : ''}${item.options?.milk ? ` · ${escapeHtml(item.options.milk)}` : ''}</div></div>`;
    }).join('') || '-';
    const toyBill = order.toyyibpay_bill_code ? `<div style="font-size:0.7rem;color:var(--text-muted);">Bill: ${escapeHtml(order.toyyibpay_bill_code)}</div>` : '';
    const paymentRef = order.payment_reference ? `<div style="font-size:0.7rem;color:var(--text-muted);">Ref: ${escapeHtml(order.payment_reference)}</div>` : '';
    const paidAt = order.paid_at ? `<div style="font-size:0.7rem;color:var(--text-muted);">Paid: ${formatCustomerDateTime(order.paid_at)}</div>` : '';
    return `<tr>
      <td style="font-weight:700;color:var(--green-accent);font-family:monospace;">${escapeHtml(order.order_number || `#${order.id}`)}<div style="font-size:0.68rem;color:var(--text-muted);">${formatCustomerDateTime(order.created_at)}</div></td>
      <td>${items}</td>
      <td><strong>${formatCustomerMoney(order.subtotal ?? order.total)}</strong><div style="font-size:0.68rem;color:var(--text-muted);">Total ${formatCustomerMoney(order.total)}</div></td>
      <td><span style="display:inline-flex;padding:3px 7px;border-radius:20px;font-size:0.68rem;font-weight:700;background:${paid ? 'rgba(22,163,74,.12)' : 'rgba(217,119,6,.12)'};color:${paid ? '#15803d' : '#b45309'};">${escapeHtml(paymentStatus)}</span><div style="font-size:0.7rem;color:var(--text-muted);">${escapeHtml(order.payment_method || '-')}</div>${toyBill}${paymentRef}${paidAt}</td>
      <td>${String(order.pickup_mode || '').toLowerCase() === 'bulk' ? 'Bulk' : (String(order.pickup_mode || '').toLowerCase() === 'schedule' ? 'Scheduled' : 'ASAP')}<div style="font-size:0.7rem;color:var(--text-muted);">${escapeHtml(order.pickup_date || '')} ${escapeHtml(order.pickup_time || '')}</div></td>
      <td>${escapeHtml(status)}</td>
    </tr>`;
  }).join('');

  return `<div class="section-label" style="padding:10px 0 6px;">Customer Order History (${orders.length}) — includes normal and bulk requests, including unpaid and cancelled records</div>
    ${favorite ? `<div style="display:inline-flex;align-items:center;gap:8px;margin:4px 0 10px;padding:8px 12px;border-radius:8px;background:var(--green-pale);color:var(--green-primary);font-size:0.8rem;"><i class="fas fa-heart"></i><span>Most Ordered Item: <strong>${escapeHtml(favorite[0])}</strong> · ${favorite[1]} ordered</span></div>` : '<div style="font-size:0.78rem;color:var(--text-muted);margin:4px 0 10px;">No paid and completed items yet.</div>'}
    <div class="order-history-scroll"><table class="mini-orders-table"><thead><tr><th>Order / Date</th><th>Items & Variants</th><th>Subtotal / Total</th><th>Payment / ToyyibPay</th><th>Pickup</th><th>Order Status</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

async function refreshExpandedCustomerOrders(customerKey) {
  if (customerOrdersLoadPromise) {
    customerOrdersRefreshQueued = true;
    return customerOrdersLoadPromise;
  }
  const requestId = ++customerOrdersRequestId;
  customerOrdersLoadPromise = (async () => {
    const client = getSupabaseClient();
    const container = document.querySelector(`[data-customer-orders="${CSS.escape(customerKey)}"]`);
    if (!client || !container) return;
    try {
      const { data, error } = await client.rpc('get_admin_customer_orders_with_bulk', { p_customer_key: customerKey });
      if (error) throw error;
      if (requestId !== customerOrdersRequestId || expandedCustomerKey !== customerKey || !container.isConnected) return;
      expandedCustomerOrders = Array.isArray(data) ? data : [];
      container.innerHTML = renderCustomerOrderHistory(expandedCustomerOrders);
    } catch (error) {
      if (requestId !== customerOrdersRequestId || expandedCustomerKey !== customerKey || !container.isConnected) return;
      console.error('[Admin Customers] Failed to load customer order history:', error);
      container.innerHTML = '<div class="empty-state"><div class="empty-title">Unable to load order history</div><div class="empty-desc">Please try again.</div></div>';
    }
  })();
  try {
    await customerOrdersLoadPromise;
  } finally {
    customerOrdersLoadPromise = null;
    if (customerOrdersRefreshQueued) {
      customerOrdersRefreshQueued = false;
      if (expandedCustomerKey) await refreshExpandedCustomerOrders(expandedCustomerKey);
    }
  }
}


function toggleCustomer(customerKey) {
  customerOrdersRequestId++;
  if (expandedCustomerKey === customerKey) {
    expandedCustomerKey = null;
    expandedCustomerOrders = [];
  } else {
    expandedCustomerKey = customerKey;
    expandedCustomerOrders = [];
  }
  renderCustomers();
}

function handleCustomerSearch() {
  clearTimeout(searchRefreshTimeout);
  currentPage = 1;
  searchRefreshTimeout = setTimeout(() => loadCustomers().catch(showCustomerLoadError), 250);
}

function handleCustomerDateFilter() {
  clearTimeout(searchRefreshTimeout);
  currentPage = 1;
  loadCustomers().catch(showCustomerLoadError);
}

function handleCustomerFilterChange() {
  currentPage = 1;
  loadCustomers().catch(showCustomerLoadError);
}

function resetCustomerFilters() {
  document.getElementById('cust-search').value = '';
  document.getElementById('cust-start-date').value = '';
  document.getElementById('cust-end-date').value = '';
  document.getElementById('cust-segment').value = 'all';
  document.getElementById('cust-sort').value = 'recent';
  currentPage = 1;
  expandedCustomerKey = null;
  expandedCustomerOrders = [];
  clearTimeout(searchRefreshTimeout);
  loadCustomers().catch(showCustomerLoadError);
}

function goToCustomerPage(page) {
  const nextPage = Number(page);
  if (!Number.isInteger(nextPage) || nextPage < 1 || nextPage > totalPages || nextPage === currentPage) return;
  currentPage = nextPage;
  expandedCustomerKey = null;
  expandedCustomerOrders = [];
  loadCustomers().catch(showCustomerLoadError);
}

function renderPagination() {
  const container = document.getElementById('customers-pagination');
  if (!container) return;
  if (totalPages <= 1) {
    container.innerHTML = totalCount ? `<span class="pagination-summary">Showing 1-${totalCount} of ${totalCount} customers</span>` : '';
    return;
  }
  const start = ((currentPage - 1) * pageSize) + 1;
  const end = Math.min(currentPage * pageSize, totalCount);
  const pageButtons = Array.from({ length: totalPages }, (_, index) => index + 1).map(page => `<button class="pagination-btn ${page === currentPage ? 'active' : ''}" data-customer-page="${page}" aria-label="Page ${page}" ${page === currentPage ? 'aria-current="page"' : ''}>${page}</button>`).join('');
  container.innerHTML = `<span class="pagination-summary">Showing ${start}-${end} of ${totalCount} customers</span><div class="pagination-controls"><button class="pagination-btn" data-customer-page="${currentPage - 1}" ${currentPage === 1 ? 'disabled' : ''}>Previous</button>${pageButtons}<button class="pagination-btn" data-customer-page="${currentPage + 1}" ${currentPage === totalPages ? 'disabled' : ''}>Next</button></div>`;
  container.querySelectorAll('[data-customer-page]').forEach(button => {
    button.addEventListener('click', () => goToCustomerPage(button.dataset.customerPage));
  });
}

function showCustomerLoadError(error) {
  console.error('[Admin Customers] Failed to load customers:', error);
  showToast('Failed to load customers. Check your access and try again.', 'error');
  customers = [];
  totalCount = 0;
  totalPages = 0;
  expandedCustomerKey = null;
  expandedCustomerOrders = [];
  document.getElementById('total-customers').textContent = '—';
  document.getElementById('total-orders-kpi').textContent = '—';
  document.getElementById('total-revenue-kpi').textContent = '—';
  document.getElementById('customers-pagination').innerHTML = '';
  document.getElementById('customers-tbody').innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-title">Unable to load customers</div><div class="empty-desc">Check the Supabase session and try again.</div></div></td></tr>';
}

function scheduleCustomerRefresh() {
  clearTimeout(customerRefreshTimeout);
  customerRefreshTimeout = setTimeout(() => loadCustomers().catch(showCustomerLoadError), 500);
}

function subscribeToCustomerChanges() {
  const client = getSupabaseClient();
  if (!client?.channel) return;
  if (customersRealtimeChannel) client.removeChannel(customersRealtimeChannel);
  customersRealtimeChannel = client
    .channel('admin-customer-management-live')
     .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleCustomerRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bulk_orders' }, scheduleCustomerRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, scheduleCustomerRefresh)
    .subscribe();
}

document.addEventListener('DOMContentLoaded', async () => {
  createSidebar('customers');
  setHeaderDate();
  try {
    if (window.supabaseAuthReady) await window.supabaseAuthReady;
    const client = getSupabaseClient();
    const { data: { session } = {} } = await client.auth.getSession();
    if (!session?.user || !await requireActiveAdmin(false)) throw new Error('Not authorized to view customers');
    await loadCustomers();
    subscribeToCustomerChanges();
  } catch (error) {
    showCustomerLoadError(error);
  }
});
