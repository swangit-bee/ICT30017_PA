// M Coffee Admin - live Supabase customer management

let customers = [];
let expandedCustomerKey = null;
let currentPage = 1;
const pageSize = 12;
let totalPages = 0;
let totalCount = 0;
let searchRefreshTimeout = null;
let customerRefreshTimeout = null;
let customersRealtimeChannel = null;
let customerLoadRequestId = 0;
let customerOrdersRequestId = 0;

function getSupabaseClient() {
  return window.supabaseClient && typeof window.supabaseClient.rpc === 'function' ? window.supabaseClient : null;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatCustomerDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' });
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
  const start = startValue ? new Date(`${startValue}T00:00:00`) : null;
  const end = endValue ? new Date(`${endValue}T00:00:00`) : null;

  if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime()))) {
    return { error: 'Enter valid activity dates.' };
  }
  if (start && end && start > end) {
    return { error: 'The activity start date must not be after the end date.' };
  }

  if (end) end.setDate(end.getDate() + 1);
  return {
    startDate: start?.toISOString() || null,
    endDate: end?.toISOString() || null
  };
}

function setCustomerFilterError(message = '') {
  const errorElement = document.getElementById('cust-filter-error');
  if (!errorElement) return;
  errorElement.textContent = message;
  errorElement.hidden = !message;
}

async function requestCustomers(client, params, dateRange) {
  const response = await client.rpc('get_admin_customers', params);
  if (!response.error || response.error.code !== 'PGRST202') return response;

  if (dateRange.startDate || dateRange.endDate) {
    throw new Error('Activity date filters are unavailable until the customer database migration is applied.');
  }

  return client.rpc('get_admin_customers', {
    p_page: params.p_page,
    p_page_size: params.p_page_size,
    p_search: params.p_search
  });
}

function hasCustomerCount(value) {
  return Number.isInteger(Number(value)) && Number(value) >= 0;
}

async function getGlobalCustomerCount(client, result, dateRange, search) {
  if (hasCustomerCount(result.global_customer_count)) {
    return Number(result.global_customer_count);
  }
  if (dateRange.startDate || dateRange.endDate) return null;
  if (!search && hasCustomerCount(result.total_count)) {
    return Number(result.total_count);
  }

  const response = await requestCustomers(client, {
    p_page: 1,
    p_page_size: pageSize,
    p_search: null,
    p_start_date: null,
    p_end_date: null
  }, { startDate: null, endDate: null });
  if (response.error) throw response.error;
  const unfilteredResult = response.data && !Array.isArray(response.data) ? response.data : {};
  return hasCustomerCount(unfilteredResult.global_customer_count)
    ? Number(unfilteredResult.global_customer_count)
    : hasCustomerCount(unfilteredResult.total_count) ? Number(unfilteredResult.total_count) : null;
}

async function loadCustomers() {
  const requestId = ++customerLoadRequestId;
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase client is unavailable');
  const dateRange = getCustomerDateRange();
  if (dateRange.error) {
    setCustomerFilterError(dateRange.error);
    customers = [];
    totalCount = 0;
    totalPages = 0;
    document.getElementById('customers-pagination').innerHTML = '';
    renderCustomers();
    return;
  }
  setCustomerFilterError();
  const search = document.getElementById('cust-search')?.value.trim() || '';
  const { data, error } = await requestCustomers(client, {
    p_page: currentPage,
    p_page_size: pageSize,
    p_search: search || null,
    p_start_date: dateRange.startDate,
    p_end_date: dateRange.endDate
  }, dateRange);
  if (error) throw error;
  if (requestId !== customerLoadRequestId) return;

  const result = data && !Array.isArray(data) ? data : { customers: [] };
  totalCount = Number(result.total_count || 0);
  totalPages = Number(result.total_pages || 0);
  if (totalPages > 0 && currentPage > totalPages) {
    currentPage = totalPages;
    return loadCustomers();
  }
  if (totalPages === 0) currentPage = 1;

  customers = Array.isArray(result.customers) ? result.customers : [];
  const globalCustomerCount = await getGlobalCustomerCount(client, result, dateRange, search);
  if (requestId !== customerLoadRequestId) return;
  document.getElementById('total-customers').textContent = globalCustomerCount === null ? '—' : globalCustomerCount;
  document.getElementById('total-orders-kpi').textContent = toFiniteNumber(result.total_orders);
  document.getElementById('total-revenue-kpi').textContent = formatCustomerMoney(result.total_revenue);
  renderCustomers();
  renderPagination();
}

function renderCustomers() {
  const tbody = document.getElementById('customers-tbody');
  if (!customers.length) {
    tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-icon"><i class="fas fa-user"></i></div><div class="empty-title">No customers found</div></div></td></tr>';
    return;
  }

  tbody.innerHTML = customers.map(customer => {
    const isOpen = expandedCustomerKey === customer.customer_key;
    const customerKey = escapeHtml(customer.customer_key);
    return `<tr>
      <td style="padding:10px 16px;width:40px;"><button class="expand-btn ${isOpen ? 'open' : ''}" data-customer-key="${customerKey}" aria-label="Toggle order history"><i class="fas fa-chevron-down"></i></button></td>
      <td><div style="display:flex;align-items:center;gap:10px;"><div class="cust-avatar">${escapeHtml(initialsFor(customer.name))}</div><div><span style="font-weight:600;color:var(--text-primary);">${escapeHtml(customer.name || '-')}</span><div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(customer.email || '-')}</div></div></div></td>
      <td><i class="fas fa-phone" style="font-size:0.7rem;margin-right:5px;color:var(--text-muted);"></i>${escapeHtml(customer.phone || '-')}</td>
      <td><strong style="color:var(--text-primary);">${toFiniteNumber(customer.order_count)}</strong></td>
      <td style="color:var(--green-accent);font-weight:700;">${formatCustomerMoney(customer.total_spent)}</td>
      <td>${formatCustomerDate(customer.last_order_at)}</td>
      <td><button class="btn btn-ghost btn-sm" data-customer-key="${customerKey}"><i class="fas fa-history"></i> Orders</button></td>
    </tr>${isOpen ? `<tr class="expand-row"><td colspan="7"><div class="expand-inner" data-customer-orders="${customerKey}"><div class="section-label" style="padding:10px 0 6px;">Loading order history...</div></div></td></tr>` : ''}`;
  }).join('');

  tbody.querySelectorAll('[data-customer-key]').forEach(button => {
    button.addEventListener('click', () => toggleCustomer(button.dataset.customerKey));
  });

  if (expandedCustomerKey) {
    loadCustomerOrders(expandedCustomerKey).catch(error => {
      if (expandedCustomerKey !== error.customerKey) return;
      const container = tbody.querySelector(`[data-customer-orders="${CSS.escape(error.customerKey)}"]`);
      if (container) container.innerHTML = '<div class="empty-state"><div class="empty-title">Unable to load order history</div><div class="empty-desc">Please try again.</div></div>';
    });
  }
}

async function loadCustomerOrders(customerKey) {
  const requestId = ++customerOrdersRequestId;
  const client = getSupabaseClient();
  const container = document.querySelector(`[data-customer-orders="${CSS.escape(customerKey)}"]`);
  if (!client || !container) return;
  const { data, error } = await client.rpc('get_admin_customer_orders', { p_customer_key: customerKey });
  if (error) {
    error.customerKey = customerKey;
    throw error;
  }
  if (requestId !== customerOrdersRequestId || expandedCustomerKey !== customerKey || !container.isConnected) return;
  const orders = Array.isArray(data) ? data : [];
  const rows = orders.map(order => `<tr><td style="font-weight:700;color:var(--green-accent);font-family:monospace;">${escapeHtml(order.order_number || `#${order.id}`)}</td><td>${formatCustomerDate(order.created_at)}</td><td>${formatCustomerMoney(order.total)}</td><td>${escapeHtml(order.payment_method || '-')}</td><td>${escapeHtml(order.pickup_mode || '-')}</td><td>${escapeHtml(order.status || '-')}</td></tr>`).join('');
  container.innerHTML = `<div class="section-label" style="padding:10px 0 6px;">Order History (${orders.length})</div>${orders.length ? `<div class="order-history-scroll"><table class="mini-orders-table"><thead><tr><th>Order</th><th>Date</th><th>Total</th><th>Payment</th><th>Pickup</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div style="color:var(--text-muted);font-size:0.8rem;">No orders found.</div>'}`;
}

function toggleCustomer(customerKey) {
  customerOrdersRequestId++;
  expandedCustomerKey = expandedCustomerKey === customerKey ? null : customerKey;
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

function resetCustomerFilters() {
  document.getElementById('cust-search').value = '';
  document.getElementById('cust-start-date').value = '';
  document.getElementById('cust-end-date').value = '';
  currentPage = 1;
  clearTimeout(searchRefreshTimeout);
  loadCustomers().catch(showCustomerLoadError);
}

function goToCustomerPage(page) {
  const nextPage = Number(page);
  if (!Number.isInteger(nextPage) || nextPage < 1 || nextPage > totalPages || nextPage === currentPage) return;
  currentPage = nextPage;
  expandedCustomerKey = null;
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
  document.getElementById('total-customers').textContent = '—';
  document.getElementById('total-orders-kpi').textContent = '—';
  document.getElementById('total-revenue-kpi').textContent = '—';
  document.getElementById('customers-pagination').innerHTML = '';
  document.getElementById('customers-tbody').innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-title">Unable to load customers</div><div class="empty-desc">Check the Supabase session and try again.</div></div></td></tr>';
}

function scheduleCustomerRefresh() {
  clearTimeout(customerRefreshTimeout);
  customerRefreshTimeout = setTimeout(() => loadCustomers().catch(showCustomerLoadError), 250);
}

function subscribeToCustomerChanges() {
  const client = getSupabaseClient();
  if (!client?.channel) return;
  if (customersRealtimeChannel) client.removeChannel(customersRealtimeChannel);
  customersRealtimeChannel = client
    .channel('admin-customer-management-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleCustomerRefresh)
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
    if (!session?.user || window.currentUser?.role !== 'admin') {
      throw new Error('Not authorized to view customers');
    }
    await loadCustomers();
    subscribeToCustomerChanges();
  } catch (error) {
    showCustomerLoadError(error);
  }
});
