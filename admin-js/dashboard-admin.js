// M Coffee Admin - Supabase-backed dashboard analytics

const DASHBOARD_TIMEZONE = 'Asia/Kuching';
const DEFAULT_REVENUE_GOAL = 1500;
let dashboardReport = null;
let dashboardRevenueChart = null;
let dashboardPopularChart = null;
let dashboardRealtimeChannels = new Map();
let dashboardInitializationPromise = null;
let dashboardAuthorizedUserId = null;
let dashboardPageUnloading = false;
let dashboardResubscribeTimer = null;
let dashboardRefreshTimer = null;
let dashboardRequest = null;
let dashboardRequestVersion = 0;
let dashboardRefreshPending = false;
let dashboardGoalRevenue = null;
let selectedRevenueMode = 'daily';
let selectedReportingPeriod = 'daily';
let dashboardRole = null;
let dashboardCanViewFinance = false;
let dashboardOperationalData = null;
let dashboardPendingBulkRequests = [];
let dashboardHourlyRevenue = [];
let dashboardBulkSummary = { revenue: 0, paid_orders: 0, total_cups: 0 };
let dashboardBulkReport = null;
let dashboardBulkPreviousRevenue = 0;
let dashboardSalesGoal = DEFAULT_REVENUE_GOAL;
let dashboardAgeRefreshTimer = null;

function getDashboardClient() {
  if (window.supabaseClient && typeof window.supabaseClient.rpc === 'function') {
    return window.supabaseClient;
  }
  if (window.supabase && typeof window.supabase.rpc === 'function') {
    return window.supabase;
  }
  return null;
}

function getTodayRange() {
  const parts = getKuchingDateParts();
  const today = `${parts.year}-${parts.month}-${parts.day}`;

  return {
    start: today,
    end: addDays(today, 1),
    previousStart: addDays(today, -1),
    previousEnd: today
  };
}

async function requireDashboardAccess() {
  const employee = await requireOperationalPageAccess('dashboard');
  if (!employee) return null;
  const role = String(employee.role || '').trim().toLowerCase();
  const isAdmin = ['admin', 'owner'].includes(role);
  if (!isAdmin) {
    window.location.replace(role === 'staff' ? 'staff-ordermanagement.html' : 'Login.html');
    return null;
  }
  dashboardRole = role;
  dashboardCanViewFinance = isAdmin;
  document.body.classList.toggle('dashboard-operational-only', !isAdmin);
  const header = document.querySelector('.header-user');
  if (header) header.lastChild.textContent = employee.name || role;
  return employee;
}

function asFiniteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatDashboardMoney(value) {
  const number = asFiniteNumber(value);
  return number === null
    ? '—'
    : `RM ${number.toLocaleString('en-MY', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
}

function getKuchingDateParts(date = new Date()) {
  return Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: DASHBOARD_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
      .formatToParts(date)
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, part.value])
  );
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function kuchingDateToUtcIso(dateString) {
  return new Date(`${dateString}T00:00:00+08:00`).toISOString();
}

function getDashboardRange() {
  const parts = getKuchingDateParts();
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  if (selectedReportingPeriod === 'weekly') {
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const start = addDays(today, -((weekday + 6) % 7));
    const end = addDays(start, 7);
    return { start, end, previousStart: addDays(start, -7), previousEnd: start };
  }
  if (selectedReportingPeriod === 'monthly') {
    const start = `${parts.year}-${parts.month}-01`;
    const nextMonthDate = new Date(`${start}T00:00:00Z`);
    nextMonthDate.setUTCMonth(nextMonthDate.getUTCMonth() + 1);
    const end = nextMonthDate.toISOString().slice(0, 10);
    const previousStartDate = new Date(`${start}T00:00:00Z`);
    previousStartDate.setUTCMonth(previousStartDate.getUTCMonth() - 1);
    const previousStart = previousStartDate.toISOString().slice(0, 10);
    return { start, end, previousStart, previousEnd: start };
  }
  return { start: today, end: addDays(today, 1), previousStart: addDays(today, -1), previousEnd: today };
}

function getReportingPeriodLabel() {
  const labels = { daily: 'Today', weekly: 'This Week', monthly: 'This Month' };
  return labels[selectedReportingPeriod] || labels.daily;
}

function updateKpiLabels() {
  const suffix = selectedReportingPeriod === 'today' ? 'Today' : '(' + getReportingPeriodLabel() + ')';
  const labels = {
    'kpi-revenue-label': 'Paid & Completed Sales ' + suffix,
    'kpi-orders-label': 'Total Orders ' + suffix,
    'kpi-customers-label': 'Customers ' + suffix
  };
  Object.entries(labels).forEach(([id, label]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = label;
  });
}

function setDashboardStatus(message, visible = true, retryable = false) {
  const status = document.getElementById('dashboard-status');
  const messageElement = document.getElementById('dashboard-status-message');
  const retry = document.getElementById('dashboard-retry');

  if (!status || !messageElement || !retry) return;

  messageElement.textContent = message;
  retry.hidden = !retryable;
  status.hidden = !visible;
}

function requireArray(value, name) {
  if (!Array.isArray(value)) {
    throw new Error(`Invalid dashboard response: ${name}.`);
  }
  return value;
}

function optionalArray(response, name) {
  if (response[name] === undefined || response[name] === null) {
    console.warn(
      `[Admin Dashboard] Optional RPC field is unavailable: ${name}`
    );
    return [];
  }

  if (!Array.isArray(response[name])) {
    console.warn(
      `[Admin Dashboard] Optional RPC field is invalid: ${name}`
    );
    return [];
  }

  return response[name];
}

function validateDashboardResponse(response) {
  if (!response || typeof response !== 'object') {
    throw new Error('Invalid dashboard response.');
  }

  if (!response.summary || typeof response.summary !== 'object') {
    throw new Error('Dashboard summary is missing.');
  }

  [
    'total_revenue',
    'total_orders',
    'average_order_value'
  ].forEach(field => {
    if (asFiniteNumber(response.summary[field]) === null) {
      throw new Error(`Dashboard summary field is invalid: ${field}.`);
    }
  });

  if (response.customer_count === undefined || response.customer_count === null) {
    console.warn(
      '[Admin Dashboard] Optional RPC field is unavailable: customer_count'
    );
    response.customer_count = null;
  } else if (asFiniteNumber(response.customer_count) === null) {
    console.warn(
      '[Admin Dashboard] Optional RPC field is invalid: customer_count'
    );
    response.customer_count = null;
  }

  requireArray(response.trend, 'trend');
  requireArray(response.top_items, 'top_items');
  requireArray(response.orders, 'orders');
  requireArray(response.comparison, 'comparison');
  response.hourly_revenue = optionalArray(response, 'hourly_revenue');

  return response;
}

function getDashboardRpcParams(range) {
  return {
    p_start_date: kuchingDateToUtcIso(range.start),
    p_end_date: kuchingDateToUtcIso(range.end),
    p_previous_start_date: kuchingDateToUtcIso(range.previousStart),
    p_previous_end_date: kuchingDateToUtcIso(range.previousEnd),
    p_page: 1,
    p_page_size: 5,
    p_search: null,
    p_status: null,
    p_sort_by: 'created_at',
    p_sort_direction: 'desc'
  };
}


function mergeDashboardSeries(normalSeries, bulkSeries) {
  const merged = new Map();
  (Array.isArray(normalSeries) ? normalSeries : []).forEach(point => merged.set(point.label, { label: point.label, revenue: Number(point.revenue || 0), orders: Number(point.orders || 0) }));
  (Array.isArray(bulkSeries) ? bulkSeries : []).forEach(point => {
    const row = merged.get(point.label) || { label: point.label, revenue: 0, orders: 0 };
    row.revenue += Number(point.revenue || 0);
    row.orders += Number(point.orders || 0);
    merged.set(point.label, row);
  });
  return [...merged.values()];
}

function mergeDashboardItems(normalItems, bulkItems) {
  const merged = new Map();
  [...(Array.isArray(normalItems) ? normalItems : []), ...(Array.isArray(bulkItems) ? bulkItems : [])].forEach(item => {
    const name = String(item.name || 'Unnamed item').trim();
    const key = name.toLocaleLowerCase();
    const row = merged.get(key) || { name, quantity: 0, revenue: 0 };
    row.quantity += Number(item.quantity || 0);
    row.revenue += Number(item.revenue || 0);
    merged.set(key, row);
  });
  return [...merged.values()].sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue || a.name.localeCompare(b.name));
}

async function loadDashboardBulkSales() {
  const panel = document.getElementById('dashboard-bulk-sales');
  if (!panel || !dashboardCanViewFinance) return;
  const range = getDashboardRange();
  try {
    const { data, error } = await getDashboardClient().rpc('get_admin_bulk_sales_report', {
      p_start_date: kuchingDateToUtcIso(range.start),
      p_end_date: kuchingDateToUtcIso(range.end)
    });
    if (error) throw error;
    const summary = data?.summary || {};
    dashboardBulkSummary = { revenue: Number(summary.revenue || 0), paid_orders: Number(summary.paid_orders || 0), total_cups: Number(summary.total_cups || 0) };
    dashboardBulkReport = data || null;
    const previous = await getDashboardClient().rpc('get_admin_bulk_sales_report', { p_start_date: kuchingDateToUtcIso(range.previousStart), p_end_date: kuchingDateToUtcIso(range.previousEnd) });
    if (previous.error) throw previous.error;
    dashboardBulkPreviousRevenue = Number(previous.data?.summary?.revenue || 0);
    document.getElementById('dashboard-bulk-revenue').textContent = formatDashboardMoney(summary.revenue);
    document.getElementById('dashboard-bulk-orders').textContent = String(Number(summary.paid_orders || 0));
    document.getElementById('dashboard-bulk-cups').textContent = String(Number(summary.total_cups || 0));
    document.getElementById('dashboard-bulk-note').textContent = 'Verified payments only · recognised by payment date · reported separately from normal orders.';
  } catch (error) {
    console.error('[Admin Dashboard] Bulk Sales report:', error);
    dashboardBulkSummary = { revenue: 0, paid_orders: 0, total_cups: 0 };
    document.getElementById('dashboard-bulk-revenue').textContent = '—';
    document.getElementById('dashboard-bulk-orders').textContent = '—';
    document.getElementById('dashboard-bulk-cups').textContent = '—';
    document.getElementById('dashboard-bulk-note').textContent = 'Bulk Sales data is unavailable. Check that the Bulk Sales reporting migration has been applied.';
  }
}

async function loadDashboardReport() {
  if (!dashboardCanViewFinance) return null;
  if (dashboardRequest) return dashboardRequest;
  const requestVersion = ++dashboardRequestVersion;
  dashboardRequest = (async () => {
    try {
      setDashboardStatus('Loading reporting-period analytics...', true, false);
      const client = getDashboardClient();
      if (!client) throw new Error('Supabase client is unavailable.');
      const result = await client.rpc('get_admin_reports', getDashboardRpcParams(getDashboardRange()));
      if (result.error) throw result.error;
      const report = validateDashboardResponse(result.data);
      if (requestVersion !== dashboardRequestVersion) return dashboardReport;
      dashboardReport = report;
      await loadDashboardBulkSales();
      renderDashboard();
      setDashboardStatus('', false, false);
      return dashboardReport;
    } catch (error) {
      console.error('[Admin Dashboard] Reporting analytics:', error);
      setDashboardStatus('Reporting analytics are unavailable. Please retry.', true, true);
      throw error;
    } finally {
      dashboardRequest = null;
      if (dashboardRefreshPending) { dashboardRefreshPending = false; scheduleDashboardRefresh(); }
    }
  })();
  return dashboardRequest;
}

async function loadDailyGoalRevenue() {
  if (!dashboardCanViewFinance) return;
  try {
    const result = await getDashboardClient().rpc('get_admin_reports', getDashboardRpcParams(getTodayRange()));
    if (result.error) throw result.error;
    const revenue = asFiniteNumber(result.data && result.data.summary && result.data.summary.total_revenue);
    if (revenue === null) throw new Error('Today completed sales are unavailable.');
    const todayRange = getTodayRange();
    const bulkResult = await getDashboardClient().rpc('get_admin_bulk_sales_report', { p_start_date: kuchingDateToUtcIso(todayRange.start), p_end_date: kuchingDateToUtcIso(todayRange.end) });
    if (bulkResult.error) throw bulkResult.error;
    dashboardGoalRevenue = revenue + Number(bulkResult.data?.summary?.revenue || 0);
  } catch (error) {
    dashboardGoalRevenue = null;
    console.warn('[Admin Dashboard] Today goal revenue unavailable:', error.message);
  }
}

async function loadDashboardGoal() {
  if (!dashboardCanViewFinance) return;
  const result = await getDashboardClient().rpc('get_dashboard_sales_goal');
  if (result.error) throw result.error;
  const goal = asFiniteNumber(result.data && result.data.goal);
  dashboardSalesGoal = goal !== null && goal >= 100 ? goal : DEFAULT_REVENUE_GOAL;
  const input = document.getElementById('goal-input');
  if (input) input.value = String(dashboardSalesGoal);
  renderRevenueGoal(dashboardGoalRevenue);
}

async function saveDashboardGoal(value) {
  const goal = Number(value);
  const status = document.getElementById('goal-save-status');
  if (!Number.isFinite(goal) || goal < 100 || goal > 1000000) {
    if (status) status.textContent = 'Enter RM100–RM1,000,000.';
    const input = document.getElementById('goal-input');
    if (input) input.value = String(dashboardSalesGoal);
    return;
  }
  if (status) status.textContent = 'Saving…';
  const result = await getDashboardClient().rpc('save_dashboard_sales_goal', { p_goal: goal });
  if (result.error) {
    if (status) status.textContent = 'Save failed — retry.';
    const input = document.getElementById('goal-input');
    if (input) input.value = String(dashboardSalesGoal);
    console.error('[Admin Dashboard] Goal save failed:', result.error);
    return;
  }
  dashboardSalesGoal = goal;
  if (status) status.textContent = 'Saved to Supabase';
  renderRevenueGoal(dashboardGoalRevenue);
}


function formatBulkApprovalPickup(dateValue, timeValue) {
  const date = dateValue ? new Date(`${dateValue}T00:00:00`) : null;
  const dateLabel = date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-MY', { day: 'numeric', month: 'short' })
    : 'Date not set';
  const time = String(timeValue || '').slice(0, 5);
  let timeLabel = '';
  if (time) {
    const [hours, minutes] = time.split(':').map(Number);
    const suffix = hours >= 12 ? 'PM' : 'AM';
    timeLabel = `${String(hours % 12 || 12).padStart(2, '0')}:${String(minutes || 0).padStart(2, '0')} ${suffix}`;
  }
  return [dateLabel, timeLabel].filter(Boolean).join(' · ');
}

function renderBulkApprovalQueue() {
  const list = document.getElementById('bulk-approval-queue-list');
  const count = document.getElementById('bulk-approval-pending-count');
  if (!list || !count) return;
  const requests = dashboardPendingBulkRequests;
  count.textContent = `${requests.length} request${requests.length === 1 ? '' : 's'} awaiting review`;
  list.replaceChildren();
  if (!requests.length) {
    const empty = document.createElement('div');
    empty.className = 'bulk-approval-empty';
    empty.textContent = 'No bulk orders are waiting for approval.';
    list.appendChild(empty);
    return;
  }
  requests.slice(0, 3).forEach(request => {
    const row = document.createElement('div');
    row.className = 'bulk-approval-row';
    const meta = document.createElement('div');
    meta.className = 'bulk-approval-meta';
    const ref = document.createElement('div');
    ref.className = 'bulk-approval-ref';
    ref.textContent = request.request_number || 'Bulk request';
    const customer = document.createElement('div');
    customer.className = 'bulk-approval-customer';
    customer.textContent = request.customer_name || 'Customer not provided';
    const pickup = document.createElement('div');
    pickup.className = 'bulk-approval-pickup';
    pickup.textContent = `Pickup: ${formatBulkApprovalPickup(request.pickup_date, request.pickup_time)}`;
    meta.append(ref, customer, pickup);
    const total = document.createElement('div');
    total.className = 'bulk-approval-total';
    total.textContent = formatDashboardMoney(request.estimated_total);
    const cups = document.createElement('small');
    cups.textContent = `${Number(request.total_cups || 0)} cups`;
    total.appendChild(cups);
    row.append(meta, total);
    list.appendChild(row);
  });
}

async function loadDashboardBulkApprovals() {
  const list = document.getElementById('bulk-approval-queue-list');
  if (!list) return;
  try {
    const client = getDashboardClient();
    if (!client) throw new Error('Supabase client is unavailable.');
    const { data, error } = await client.rpc('admin_list_bulk_orders', { p_status: 'pending_approval' });
    if (error) throw error;
    dashboardPendingBulkRequests = Array.isArray(data) ? data : [];
    renderBulkApprovalQueue();
  } catch (error) {
    console.error('[Admin Dashboard] Pending bulk approvals:', error);
    const count = document.getElementById('bulk-approval-pending-count');
    if (count) count.textContent = 'Unable to load pending requests';
    if (list) {
      list.replaceChildren();
      const message = document.createElement('div');
      message.className = 'bulk-approval-empty';
      message.textContent = 'Bulk approval data is unavailable. Use Refresh to try again.';
      list.appendChild(message);
    }
  }
}

async function loadDashboardOperationalSummary() {
  const result = await getDashboardClient().rpc('get_dashboard_operational_summary');
  if (result.error) throw result.error;
  dashboardOperationalData = result.data || {};
  renderOperationalSummary();
}

function renderOperationalSummary() {
  const data = dashboardOperationalData || {};
  const counts = data.status_counts || {};
  const total = Number(counts.queued || 0) + Number(counts.preparing || 0) + Number(counts.ready || 0);
  const kpi = document.getElementById('kpi-pending');
  if (kpi) kpi.textContent = String(total);
  const panel = document.getElementById('pending-actions');
  if (panel) {
    panel.replaceChildren();
    [['Queued',counts.queued || 0],['Preparing',counts.preparing || 0],['Ready for pickup',counts.ready || 0]].forEach(([label,count]) => {
      const row = document.createElement('div');
      row.className = 'pending-action-row';
      const name = document.createElement('span'); name.textContent = label;
      const value = document.createElement('strong'); value.textContent = String(count);
      row.append(name,value); panel.appendChild(row);
    });
    const link = document.createElement('a');
    link.className = 'btn btn-ghost btn-sm'; link.href = 'admin-orders.html'; link.textContent = 'Open order management';
    panel.appendChild(link);
  }
  const oldest = document.getElementById('oldest-open-order');
  if (oldest) {
    const mins = asFiniteNumber(data.oldest_wait_minutes);
    oldest.textContent = mins === null ? 'Oldest waiting: —' : 'Oldest waiting: ' + Math.max(0,Math.floor(mins)) + 'm';
  }
  const soldOut = Number(data.sold_out_count || 0);
  const pill = document.getElementById('sold-out-alert');
  const label = document.getElementById('sold-out-alert-count');
  if (pill && label) {
    pill.hidden = soldOut <= 0;
    label.textContent = soldOut + ' Item' + (soldOut === 1 ? '' : 's') + ' Sold Out';
  }
}

async function loadDashboardHourlyRevenue() {
  if (!dashboardCanViewFinance) return;
  const range = getDashboardRange();
  const result = await getDashboardClient().rpc('get_dashboard_hourly_revenue_split', {
    p_start_date: kuchingDateToUtcIso(range.start),
    p_end_date: kuchingDateToUtcIso(range.end)
  });
  if (result.error) throw result.error;
  dashboardHourlyRevenue = Array.isArray(result.data) ? result.data : [];
}

function renderDashboard() {
  if (!dashboardCanViewFinance || !dashboardReport) return;
  const summary = dashboardReport.summary;
  const comparison = dashboardReport.comparison && dashboardReport.comparison[0];
  updateKpiLabels();
  const completedOrders = Number(summary.completed_orders || 0) + dashboardBulkSummary.paid_orders;
  const combinedRevenue = Number(summary.total_revenue || 0) + dashboardBulkSummary.revenue;
  dashboardReport.combinedTrend = mergeDashboardSeries(dashboardReport.trend, dashboardBulkReport?.trend);
  dashboardReport.combinedTopItems = mergeDashboardItems(dashboardReport.top_items, dashboardBulkReport?.top_items);
  dashboardReport.combinedOrders = [
    ...(dashboardReport.orders || []).map(order => ({ ...order, order_type: 'Normal' })),
    ...((dashboardBulkReport?.orders || []).map(order => ({ id: order.request_number, order_number: order.request_number, customer_name: order.customer_name, total: order.revenue, paid_at: order.paid_at, status: 'completed', order_type: 'Bulk', items: [] })))
  ].sort((a, b) => new Date(b.created_at || b.paid_at || 0) - new Date(a.created_at || a.paid_at || 0));
  document.getElementById('kpi-revenue').textContent = formatDashboardMoney(combinedRevenue);
  document.getElementById('kpi-orders').textContent = String(Number(summary.total_orders || 0) + dashboardBulkSummary.paid_orders);
  document.getElementById('kpi-customers').textContent = dashboardReport.customer_count === null ? '—' : String(dashboardReport.customer_count);
  document.getElementById('kpi-aov').textContent = formatDashboardMoney(completedOrders > 0 ? combinedRevenue / completedOrders : 0);
  renderComparison(comparison);
  renderRevenueGoal(dashboardGoalRevenue);
  initRevenueChart(selectedRevenueMode);
  initPopularChart();
  renderRecentOrders();
}

function renderComparison(comparison) {
  const current = asFiniteNumber(comparison?.selected_revenue) + dashboardBulkSummary.revenue;
  const previous = asFiniteNumber(comparison?.previous_revenue) + dashboardBulkPreviousRevenue;
  const revenueChange = document.getElementById('kpi-revenue-change');
  const ordersChange = document.getElementById('kpi-orders-change');
  const comparisonLabel = selectedReportingPeriod === 'today'
    ? 'vs yesterday'
    : 'vs previous equivalent period';

  if (revenueChange) {
    revenueChange.textContent = current === null || previous === null
      ? '—'
      : previous === 0
        ? current > 0 ? `No previous sales (${comparisonLabel})` : `0.0% ${comparisonLabel}`
        : `${((current - previous) / previous * 100).toFixed(1)}% ${comparisonLabel}`;
  }

  if (ordersChange) {
    ordersChange.textContent = 'Completed / paid orders only';
  }
}

function renderRevenueGoal(currentRevenue) {
  const input = document.getElementById('goal-input');
  const goal = Math.max(
    dashboardSalesGoal || DEFAULT_REVENUE_GOAL,
    100
  );
  const current = asFiniteNumber(currentRevenue);
  const bar = document.getElementById('goal-bar');

  if (current === null) {
    document.getElementById('goal-current').textContent = '—';
    document.getElementById('goal-pct-label').textContent = '—';
    bar.style.width = '0%';
    return;
  }

  const percentage = Math.min((current / goal) * 100, 100);
  const achieved = current >= goal;

  bar.style.width = `${percentage.toFixed(1)}%`;
  bar.style.background = achieved
    ? 'linear-gradient(90deg,#2D6A4F,#52B788)'
    : 'linear-gradient(90deg,var(--green-primary),var(--green-accent))';
  document.getElementById('goal-pct-label').textContent =
    `${percentage.toFixed(1)}%`;
  document.getElementById('goal-pct-label').style.color =
    achieved ? 'var(--success)' : 'var(--text-primary)';
  document.getElementById('goal-current').textContent =
    formatDashboardMoney(current);
  document.getElementById('goal-remaining').textContent = achieved
    ? 'Goal achieved!'
    : `${formatDashboardMoney(goal - current)} to go`;
  document.getElementById('goal-target-label').textContent =
    `Goal: ${formatDashboardMoney(goal)}`;
  document.getElementById('goal-subtitle').textContent = achieved
    ? 'Daily goal achieved.'
    : `${percentage.toFixed(1)}% of today’s goal reached.`;
}

function updateGoal(value) { saveDashboardGoal(value).catch(error => console.error('[Admin Dashboard] Goal save failed:', error)); }

function createChart(existingChart, canvas, config) {
  if (existingChart) {
    existingChart.destroy();
  }
  return new Chart(canvas.getContext('2d'), config);
}

function chartTooltip() {
  return {
    backgroundColor: '#fff',
    borderColor: 'rgba(27,67,50,0.2)',
    borderWidth: 1,
    titleColor: '#132218',
    bodyColor: '#3A5C47'
  };
}

function initRevenueChart(mode = 'daily') {
  const canvas = document.getElementById('revenueChart');
  const empty = document.getElementById('hourly-empty');
  if (!canvas || !dashboardReport) return;

  selectedRevenueMode = mode === 'hourly' ? 'hourly' : 'daily';
  if (empty) empty.hidden = selectedRevenueMode !== 'hourly';
  if (typeof Chart === 'undefined') return;

  const points = selectedRevenueMode === 'daily'
    ? (dashboardReport.combinedTrend || dashboardReport.trend)
    : dashboardHourlyRevenue;
  const subtitle = document.getElementById('revenue-chart-subtitle');

  if (subtitle) {
    subtitle.textContent = selectedRevenueMode === 'hourly'
      ? 'Revenue by Hour of Day · ' + getReportingPeriodLabel() + ' (Asia/Kuching)'
      : 'Total earnings over time';
  }

  if (selectedRevenueMode === 'hourly' && !points.length) {
    if (dashboardRevenueChart) {
      dashboardRevenueChart.destroy();
      dashboardRevenueChart = null;
    }
    canvas.hidden = true;
    if (empty) empty.hidden = false;
    return;
  }

  canvas.hidden = false;
  if (empty) empty.hidden = true;
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 0, 200);
  gradient.addColorStop(0, 'rgba(82,183,136,0.35)');
  gradient.addColorStop(1, 'rgba(82,183,136,0)');

  dashboardRevenueChart = createChart(dashboardRevenueChart, canvas, {
    type: 'line',
    data: {
      labels: points.map(point => point.label || (String(point.hour).padStart(2,'0') + ':00')),
      datasets: [{
        label: 'Revenue (RM)',
        data: points.map(point => Number(selectedRevenueMode === 'hourly' ? point.normal_revenue : point.revenue) || 0),
        fill: true,
        backgroundColor: gradient,
        borderColor: '#52B788',
        borderWidth: 2.5,
        pointBackgroundColor: '#52B788',
        pointRadius: 4,
        pointHoverRadius: 6,
        tension: 0.4
      }, ...(selectedRevenueMode === 'hourly' ? [{
        label: 'Verified Bulk Sales (RM)', data: points.map(point => Number(point.bulk_revenue || 0)),
        fill: false, borderColor: '#D4A017', backgroundColor: '#D4A017', borderWidth: 2, pointRadius: 3, tension: 0.35
      }] : [])]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: selectedRevenueMode === 'hourly' },
        tooltip: {
          ...chartTooltip(),
          callbacks: {
            label: contextValue =>
              ` RM ${Number(contextValue.parsed.y).toFixed(2)}`
          }
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(27,67,50,0.06)' },
          ticks: { color: '#7A9E8A' }
        },
        y: {
          grid: { color: 'rgba(27,67,50,0.06)' },
          ticks: { color: '#7A9E8A', callback: value => `RM ${value}` }
        }
      }
    }
  });
}

async function switchRevChart(mode) {
  document.getElementById('btn-daily').classList.toggle('active', mode === 'daily');
  document.getElementById('btn-hourly').classList.toggle('active', mode === 'hourly');
  if (mode === 'hourly') {
    try { await loadDashboardHourlyRevenue(); initRevenueChart('hourly'); }
    catch (error) { console.error('[Admin Dashboard] Hourly aggregation failed:', error); dashboardHourlyRevenue = []; initRevenueChart('hourly'); }
    return;
  }
  initRevenueChart('daily');
}

function initPopularChart() {
  const canvas = document.getElementById('popularChart');
  const empty = document.getElementById('popular-empty');
  if (!canvas || !dashboardReport) return;

  const items = (dashboardReport.combinedTopItems || dashboardReport.top_items).slice(0, 5);
  if (dashboardPopularChart) {
    dashboardPopularChart.destroy();
    dashboardPopularChart = null;
  }
  if (!items.length) {
    canvas.hidden = true;
    if (empty) empty.hidden = false;
    return;
  }
  if (typeof Chart === 'undefined') return;

  canvas.hidden = false;
  if (empty) empty.hidden = true;
  dashboardPopularChart = createChart(dashboardPopularChart, canvas, {
    type: 'bar',
    data: {
      labels: items.map(item => String(item.name || 'Unnamed item')),
      datasets: [{
        label: 'Quantity sold',
        data: items.map(item => Number(item.quantity || 0)),
        backgroundColor: [
          'rgba(82,183,136,0.85)',
          'rgba(82,183,136,0.7)',
          'rgba(82,183,136,0.55)',
          'rgba(82,183,136,0.4)',
          'rgba(82,183,136,0.3)'
        ],
        borderRadius: 6,
        borderSkipped: false
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: chartTooltip()
      },
      scales: {
        x: {
          grid: { color: 'rgba(27,67,50,0.06)' },
          ticks: { color: '#7A9E8A' }
        },
        y: {
          grid: { display: false },
          ticks: { color: '#3A5C47' }
        }
      }
    }
  });
}

function appendTextElement(parent, tagName, className, text) {
  const element = document.createElement(tagName);
  element.className = className;
  element.textContent = text;
  parent.appendChild(element);
  return element;
}

function renderRecentOrders() {
  const container = document.getElementById('recent-orders-list');
  if (!container || !dashboardReport) return;

  while (container.firstChild) container.removeChild(container.firstChild);

  const recentOrders = dashboardReport.combinedOrders || dashboardReport.orders || [];
  if (!recentOrders.length) {
    appendTextElement(container, 'div', 'empty-state', 'No orders found');
    return;
  }

  recentOrders.slice(0, 5).forEach(order => {
    const row = document.createElement('div');
    row.className = 'recent-order-row';

    const icon = document.createElement('div');
    icon.className = 'order-icon';
    const iconElement = document.createElement('i');
    iconElement.className = 'fas fa-coffee';
    icon.appendChild(iconElement);

    const meta = document.createElement('div');
    meta.className = 'order-meta';
    const name = document.createElement('div');
    name.className = 'order-name';
    name.appendChild(document.createTextNode(order.customer_name || 'Customer'));
    const badge = document.createElement('span');
    badge.className = 'badge badge-muted';
    badge.style.fontSize = '0.65rem';
    badge.style.padding = '2px 7px';
    badge.textContent = `${order.order_type || 'Normal'} · ${String(order.status || 'unknown')}`;
    name.appendChild(document.createTextNode(' '));
    name.appendChild(badge);
    meta.appendChild(name);

    const itemText = Array.isArray(order.items)
      ? order.items.map(item =>
        `${item.name || 'Item'} x${Number(item.quantity || 1)}`
      ).join(', ')
      : '';
    appendTextElement(
      meta,
      'div',
      'order-items-text',
      itemText || 'No items recorded'
    );

    const amount = document.createElement('div');
    amount.className = 'order-amount';
    amount.textContent = formatDashboardMoney(order.total);

    row.append(icon, meta, amount);
    container.appendChild(row);
  });
}

function scheduleDashboardRefresh() {
  clearTimeout(dashboardRefreshTimer);
  dashboardRefreshTimer = setTimeout(async () => {
    try {
      await loadDashboardOperationalSummary();
      await loadDashboardBulkApprovals();
      if (dashboardCanViewFinance) {
        await loadDailyGoalRevenue();
        await loadDashboardReport();
        if (selectedRevenueMode === 'hourly') { await loadDashboardHourlyRevenue(); initRevenueChart('hourly'); }
      }
    } catch (error) { console.warn('[Admin Dashboard] Realtime refresh failed:', error.message); }
  }, 400);
}

function handleDashboardRealtimeEvent(payload) {
  const event = payload?.eventType || 'UNKNOWN';
  const table = payload?.table || 'unknown table';
  console.info(
    `[Admin Dashboard] Realtime ${event} received for ${table}. Refreshing analytics.`
  );
  scheduleDashboardRefresh();
}

function getRealtimeErrorDetails(error) {
  if (!error) return null;

  return {
    name: error.name,
    message: error.message,
    code: error.code,
    reason: error.reason,
    status: error.status
  };
}

function getRealtimeSocketDetails() {
  const client = getDashboardClient();
  const realtime = client?.realtime;

  return {
    connectionState: realtime?.connectionState,
    isConnected: realtime?.isConnected
  };
}

function logRealtimeStatus(table, status, error) {
  const details = {
    table,
    status,
    error: getRealtimeErrorDetails(error),
    socket: getRealtimeSocketDetails()
  };

  if (status === 'SUBSCRIBED') {
    console.info('[Admin Dashboard] Realtime subscription status:', details);
    return;
  }

  if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
    console.error('[Admin Dashboard] Realtime subscription status:', details);
    setDashboardStatus(
      `Live updates for ${table} are unavailable. Use Refresh to try again.`,
      true,
      true
    );
    return;
  }

  if (status === 'CLOSED') {
    console.warn('[Admin Dashboard] Realtime subscription status:', details);
  }
}

async function removeDashboardRealtimeChannels(client, reason = 'explicit cleanup') {
  const channels = [...dashboardRealtimeChannels.entries()];
  dashboardRealtimeChannels.clear();
  console.info(
    '[Admin Dashboard] Removing realtime channels:',
    { reason, tables: channels.map(([table]) => table) }
  );

  await Promise.all(
    channels.map(([, channel]) => client.removeChannel(channel))
  );
}

function isHealthyRealtimeChannel(channel) {
  return channel?.state === 'joined' || channel?.state === 'joining';
}

function createDashboardRealtimeChannel(client, table) {
  console.info(
    `[Admin Dashboard] Creating realtime channel for ${table}.`,
    { reason: 'dashboard authorized and no healthy channel exists' }
  );
  let channel = client.channel(`admin-dashboard-${table}-live`);
  const events = ['INSERT', 'UPDATE', 'DELETE'];

  events.forEach(event => {
    channel = channel.on('postgres_changes', {
      event,
      schema: 'public',
      table
    }, handleDashboardRealtimeEvent);
  });

  channel.subscribe((status, error) => {
    logRealtimeStatus(table, status, error);
    if (
      (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT')
      && !dashboardPageUnloading
      && dashboardRealtimeChannels.get(table) === channel
    ) {
      dashboardRealtimeChannels.delete(table);
      console.warn(
        `[Admin Dashboard] Scheduling realtime channel recreation for ${table}.`
      );
      client.removeChannel(channel).catch(removeError => {
        console.error(
          `[Admin Dashboard] Failed to remove failed ${table} channel:`,
          getRealtimeErrorDetails(removeError)
        );
      });
      clearTimeout(dashboardResubscribeTimer);
  clearInterval(dashboardAgeRefreshTimer);
      dashboardResubscribeTimer = setTimeout(() => {
        subscribeToDashboardChanges().catch(resubscribeError => {
          console.error(
            '[Admin Dashboard] Failed to recreate realtime channels:',
            getRealtimeErrorDetails(resubscribeError)
          );
        });
      }, 1000);
    }
  });

  return channel;
}

async function subscribeToDashboardChanges() {
  const client = getDashboardClient();
  if (!client?.channel) return;
  if (!dashboardAuthorizedUserId) {
    console.warn(
      '[Admin Dashboard] Realtime subscription skipped before admin authorization.'
    );
    return;
  }

  const tables = ['orders', 'order_items', 'menu', 'bulk_orders'];
  for (const table of tables) {
    const existingChannel = dashboardRealtimeChannels.get(table);
    if (isHealthyRealtimeChannel(existingChannel)) {
      console.info(
        `[Admin Dashboard] Reusing healthy realtime channel for ${table}.`
      );
      continue;
    }

    if (existingChannel) {
      await client.removeChannel(existingChannel);
      dashboardRealtimeChannels.delete(table);
      console.info(
        `[Admin Dashboard] Removed stale realtime channel for ${table}.`,
        { reason: `channel state was ${existingChannel.state || 'unknown'}` }
      );
    }

    dashboardRealtimeChannels.set(
      table,
      createDashboardRealtimeChannel(client, table)
    );
  }
}

async function initializeDashboard() {
  if (dashboardInitializationPromise) {
    console.info('[Admin Dashboard] Reusing existing dashboard initialization.');
    return dashboardInitializationPromise;
  }

  dashboardInitializationPromise = (async () => {
    createSidebar('dashboard');
    setHeaderDate();

    try {
      if (window.supabaseAuthReady) {
        await window.supabaseAuthReady;
      }

      const employee = await requireDashboardAccess();
      if (!employee) return;
      dashboardAuthorizedUserId = window.currentUser?.id || employee.auth_id || null;

      Chart.defaults.color = '#7A9E8A';
      Chart.defaults.borderColor = 'rgba(27,67,50,0.07)';
      Chart.defaults.font.family = "'Inter', sans-serif";

      await loadDashboardOperationalSummary();
      await loadDashboardBulkApprovals();
      if (dashboardCanViewFinance) {
        await loadDashboardGoal();
        await loadDailyGoalRevenue();
        await loadDashboardReport();
      }
      await subscribeToDashboardChanges();
      dashboardAgeRefreshTimer = setInterval(() => { loadDashboardOperationalSummary().catch(error => console.warn('[Admin Dashboard] Queue refresh failed:', error.message)); loadDashboardBulkApprovals(); }, 60000);
    } catch (error) {
      console.error('[Admin Dashboard]', error);
      setDashboardStatus(
        'Dashboard analytics are unavailable. Please retry.',
        true,
        true
      );
    }
  })();

  return dashboardInitializationPromise;
}

document.addEventListener('DOMContentLoaded', initializeDashboard);

document.addEventListener('DOMContentLoaded', () => {
  const refreshAll = async () => {
    try {
      await loadDashboardOperationalSummary();
      await loadDashboardBulkApprovals();
      if (dashboardCanViewFinance) {
        await loadDashboardGoal(); await loadDailyGoalRevenue(); await loadDashboardReport();
        if (selectedRevenueMode === 'hourly') { await loadDashboardHourlyRevenue(); initRevenueChart('hourly'); }
      }
    } catch (error) { console.error('[Admin Dashboard] Refresh failed:', error); }
  };
  document.getElementById('dashboard-retry')?.addEventListener('click', refreshAll);
  document.getElementById('dashboard-refresh')?.addEventListener('click', refreshAll);
  document.getElementById('dashboard-period')?.addEventListener('click', event => {
    const button = event.target.closest('[data-period]');
    if (!button) return;
    const nextPeriod = button.dataset.period;
    if (!['daily','weekly','monthly'].includes(nextPeriod) || nextPeriod === selectedReportingPeriod) return;
    selectedReportingPeriod = nextPeriod;
    document.querySelectorAll('#dashboard-period [data-period]').forEach(option => {
      const active = option.dataset.period === selectedReportingPeriod;
      option.classList.toggle('active', active);
      option.setAttribute('aria-pressed', String(active));
    });
    updateKpiLabels();
    if (dashboardCanViewFinance) {
      loadDashboardReport().then(() => selectedRevenueMode === 'hourly' ? loadDashboardHourlyRevenue().then(() => initRevenueChart('hourly')) : null).catch(() => {});
    }
  });
});

window.addEventListener('pagehide', () => {
  dashboardPageUnloading = true;
  clearTimeout(dashboardRefreshTimer);
  clearTimeout(dashboardResubscribeTimer);
  const client = getDashboardClient();
  if (dashboardRealtimeChannels.size && client?.removeChannel) {
    removeDashboardRealtimeChannels(client, 'pagehide').catch(error => {
      console.error(
        '[Admin Dashboard] Failed to clean up realtime channels:',
        getRealtimeErrorDetails(error)
      );
    });
  }
});
