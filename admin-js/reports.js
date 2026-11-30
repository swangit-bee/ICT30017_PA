// M Coffee Admin - Supabase-backed reports

const REPORT_TIMEZONE = 'Asia/Kuching';
let currentPeriod = 'monthly';
let reportData = null;
let reportRequestId = 0;
let rptChart;
let reportsRealtimeChannel = null;
let reportRefreshTimeout;
let reportFilterTimeout;
let bulkSalesOrdersPage = 1;
const BULK_SALES_PAGE_SIZE = 5;

function getReportsSupabaseClient() {
  if (window.supabaseClient && typeof window.supabaseClient.rpc === 'function') return window.supabaseClient;
  if (window.supabase && typeof window.supabase.rpc === 'function') return window.supabase;
  return null;
}

async function requireReportsAdminAccess() { return requireActiveAdmin(); }

function getStatusLabel(status) {
  return String(status || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, character => character.toUpperCase());
}

function hasPdfExportSupport() {
  if (typeof window.jspdf?.jsPDF !== 'function') return false;
  try {
    return typeof new window.jspdf.jsPDF().autoTable === 'function';
  } catch (error) {
    console.warn('[Admin Reports] PDF export is unavailable:', error);
    return false;
  }
}

function hasExcelExportSupport() {
  return typeof window.XLSX?.utils?.book_new === 'function'
    && typeof window.XLSX.utils.aoa_to_sheet === 'function'
    && typeof window.XLSX.writeFile === 'function';
}

function setExportButtonsDisabled(isDisabled) {
  const excelButton = document.getElementById('export-excel-btn');
  const pdfButton = document.getElementById('export-pdf-btn');
  if (excelButton) excelButton.disabled = isDisabled || !hasExcelExportSupport();
  if (pdfButton) pdfButton.disabled = isDisabled || !hasPdfExportSupport();
}

function escapeReportHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function getKuchingDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: REPORT_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function previousMonthStart(dateString) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, 7) + '-01';
}

function kuchingDateToUtcIso(dateString) {
  return new Date(`${dateString}T00:00:00+08:00`).toISOString();
}

function getPeriodDates(period) {
  const now = getKuchingDateParts();
  const today = `${now.year}-${now.month}-${now.day}`;
  if (period === 'daily') return { start: today, end: addDays(today, 1), previousStart: addDays(today, -1), previousEnd: today };
  if (period === 'weekly') {
    const date = new Date(`${today}T00:00:00Z`);
    const mondayOffset = (date.getUTCDay() + 6) % 7;
    const start = addDays(today, -mondayOffset);
    const end = addDays(today, 1);
    const elapsedDays = Math.round((new Date(`${end}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / 86400000);
    const previousStart = addDays(start, -7);
    return { start, end, previousStart, previousEnd: addDays(previousStart, elapsedDays) };
  }
  const start = `${now.year}-${now.month}-01`;
  const elapsedDays = Math.round((new Date(`${today}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / 86400000) + 1;
  const previousStart = previousMonthStart(start);
  return { start, end: addDays(start, elapsedDays), previousStart, previousEnd: addDays(previousStart, elapsedDays) };
}

function getSelectedDateRange() {
  const start = document.getElementById('report-start-date')?.value;
  const end = document.getElementById('report-end-date')?.value;
  if (!start || !end) return { error: 'Select both a start date and an end date.' };
  if (start > end) return { error: 'The report start date must not be after the end date.' };
  const today = getKuchingDateParts();
  const todayString = `${today.year}-${today.month}-${today.day}`;
  if (end > todayString) return { error: 'Future dates are not available for reports.' };
  const duration = Math.round((new Date(`${end}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / 86400000) + 1;
  return { start, end: addDays(end, 1), previousStart: addDays(start, -duration), previousEnd: start };
}

function getReportRange() {
  if (currentPeriod === 'custom') return getSelectedDateRange();
  return getPeriodDates(currentPeriod);
}

function getRpcParams(range, page = 1, pageSize = 5) {
  return {
    p_start_date: kuchingDateToUtcIso(range.start),
    p_end_date: kuchingDateToUtcIso(range.end),
    p_previous_start_date: kuchingDateToUtcIso(range.previousStart),
    p_previous_end_date: kuchingDateToUtcIso(range.previousEnd),
    p_page: page,
    p_page_size: pageSize,
    p_search: document.getElementById('report-search')?.value.trim() || null,
    p_status: null,
    p_sort_by: 'created_at',
    p_sort_direction: 'desc'
  };
}

function setLoadingState(isLoading) {
  document.querySelectorAll('.report-data').forEach(element => { element.style.opacity = isLoading ? '0.45' : '1'; });
  document.getElementById('reports-loading').hidden = !isLoading;
  setExportButtonsDisabled(isLoading || !hasPdfExportSupport());
}

function showReportsError(message) {
  const errorState = document.getElementById('reports-error');
  errorState.textContent = message;
  errorState.hidden = false;
}

function hideReportsError() {
  document.getElementById('reports-error').hidden = true;
}

function getEmptyMessage(colspan) {
  return `<tr><td colspan="${colspan}"><div class="empty-state"><div class="empty-title">No sales data</div><div class="empty-desc">There are no records matching the selected filters.</div></div></td></tr>`;
}


function mergeReportTrend(normal, bulk) {
  const rows = new Map();
  [...normal, ...bulk].forEach(point => {
    const key = point.label;
    const row = rows.get(key) || { label: key, revenue: 0, orders: 0 };
    row.revenue += Number(point.revenue || 0);
    row.orders += Number(point.orders || 0);
    rows.set(key, row);
  });
  return [...rows.values()];
}

function mergeReportItems(normal, bulk) {
  const rows = new Map();
  [...normal, ...bulk].forEach(item => {
    const name = String(item.name || 'Unnamed item').trim();
    const key = name.toLocaleLowerCase();
    const row = rows.get(key) || { name, quantity: 0, revenue: 0 };
    row.quantity += Number(item.quantity || 0);
    row.revenue += Number(item.revenue || 0);
    rows.set(key, row);
  });
  return [...rows.values()].sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue || a.name.localeCompare(b.name));
}

async function loadReports() {
  const client = getReportsSupabaseClient();
  if (!client) throw new Error('Supabase client is unavailable');
  const range = getReportRange();
  if (range.error) throw new Error(range.error);
  const requestId = ++reportRequestId;
  const params = getRpcParams(range);
  const { data, error } = await client.rpc('get_admin_reports', params);
  if (error) throw error;
  const [bulkResult, previousBulkResult] = await Promise.all([
    client.rpc('get_admin_bulk_sales_report', { p_start_date: params.p_start_date, p_end_date: params.p_end_date }),
    client.rpc('get_admin_bulk_sales_report', { p_start_date: params.p_previous_start_date, p_end_date: params.p_previous_end_date })
  ]);
  if (bulkResult.error) throw bulkResult.error;
  if (previousBulkResult.error) throw previousBulkResult.error;
  if (requestId !== reportRequestId) return;
  reportData = data || {};
  reportData.bulk_sales = bulkResult.data || {};
  reportData.bulk_previous_sales = previousBulkResult.data || {};
  renderReports(range);
}

function renderReports(range) {
  const summary = reportData.summary || {};
  const bulkSummary = (reportData.bulk_sales && reportData.bulk_sales.summary) || {};
  const combinedRevenue = Number(summary.total_revenue || 0) + Number(bulkSummary.revenue || 0);
  const combinedPaidOrders = Number(summary.completed_orders || 0) + Number(bulkSummary.paid_orders || 0);
  document.getElementById('rpt-total-revenue').textContent = formatRM(combinedRevenue);
  document.getElementById('rpt-avg-order').textContent = formatRM(combinedPaidOrders ? combinedRevenue / combinedPaidOrders : 0);
  document.getElementById('rpt-top-item').textContent = summary.top_item || '—';
  document.getElementById('rpt-completed-orders').textContent = combinedPaidOrders;
  document.getElementById('rpt-cancelled-orders').textContent = Number(summary.cancelled_orders || 0);
  document.getElementById('rpt-bulk-revenue').textContent = formatRM(bulkSummary.revenue || 0);
  document.getElementById('rpt-bulk-orders').textContent = Number(bulkSummary.paid_orders || 0);
  document.getElementById('rpt-bulk-cups').textContent = Number(bulkSummary.total_cups || 0);
  document.getElementById('rpt-bulk-note').textContent = reportData.bulk_sales.recognised_sales_definition || 'Verified paid Bulk Orders only; reported separately from ASAP and Scheduled orders.';
  document.getElementById('report-period-label').textContent = `${range.start} to ${addDays(range.end, -1)} (${REPORT_TIMEZONE})`;
  const combinedTrend = mergeReportTrend(reportData.trend || [], reportData.bulk_sales?.trend || []);
  const combinedItems = mergeReportItems(reportData.top_items || [], reportData.bulk_sales?.top_items || []);
  document.getElementById('rpt-top-item').textContent = combinedItems[0]?.name || '—';
  renderRevenueChart(combinedTrend);
  renderPeakBars(reportData.peak_hours || []);
  renderSalesByItem(combinedItems.slice(0, 10));
  renderOrderHistory(reportData.orders || []);
  renderBulkSalesOrders(reportData.bulk_sales?.orders || []);
  renderPagination();
}

function renderRevenueChart(trend) {
  if (typeof Chart === 'undefined') return;
  const context = document.getElementById('rpt-revenue-chart').getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 0, 180);
  gradient.addColorStop(0, 'rgba(82,183,136,0.3)');
  gradient.addColorStop(1, 'rgba(82,183,136,0)');
  if (rptChart) rptChart.destroy();
  rptChart = new Chart(context, {
    type: 'line',
    data: { labels: trend.map(point => point.label), datasets: [{ label: 'Paid & completed order value (RM)', data: trend.map(point => Number(point.revenue || 0)), fill: true, backgroundColor: gradient, borderColor: '#2D6A4F', borderWidth: 2.5, pointBackgroundColor: '#2D6A4F', pointRadius: 4, tension: 0.4 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: context => ` RM ${Number(context.parsed.y || 0).toFixed(2)}` } } }, scales: { y: { ticks: { callback: value => `RM ${value}` } } } }
  });
}

function renderPeakBars(peakHours) {
  const container = document.getElementById('peak-bars');
  const axis = document.getElementById('peak-hour-axis');
  const axisIndexes = [...new Set([0, 2, 4, peakHours.length - 1])].filter(index => index >= 0 && index < peakHours.length);
  if (axis) {
    axis.innerHTML = axisIndexes
      .map(index => `<span>${escapeReportHtml(peakHours[index].label)}</span>`)
      .join('');
  }
  const max = Math.max(...peakHours.map(point => Number(point.orders || 0)), 0);
  if (!max) {
    container.innerHTML = '<div class="empty-state" style="width:100%;"><div class="empty-desc">No orders in this period.</div></div>';
    return;
  }
  container.innerHTML = peakHours.map(point => {
    const orders = Number(point.orders || 0);
    const height = Math.max(4, Math.round((orders / max) * 76));
    return `<div class="peak-bar-wrap" title="${escapeReportHtml(point.label)}: ${orders} orders"><span class="${orders === max ? 'best-tag' : ''}" style="${orders === max ? '' : 'height:16px;display:block;'}">${orders === max ? 'PEAK' : ''}</span><div class="peak-bar" style="height:${height}px;${orders === max ? 'background:var(--green-accent);' : ''}"></div><span class="peak-label">${escapeReportHtml(point.label)}</span></div>`;
  }).join('');
}



function renderSalesByItem(items) {
  const tbody = document.getElementById('sales-by-item-tbody');
  items = (items || []).slice(0, 10);
  if (!items.length) { tbody.innerHTML = getEmptyMessage(5); return; }
  const totalRevenue = items.reduce((sum, item) => sum + Number(item.revenue || 0), 0);
  tbody.innerHTML = items.map((item, index) => {
    const revenue = Number(item.revenue || 0);
    const share = totalRevenue ? (revenue / totalRevenue * 100).toFixed(1) : '0.0';
    return `<tr><td>${index + 1}</td><td>${escapeReportHtml(item.name)}</td><td>${Number(item.quantity || 0)}</td><td>${formatRM(revenue)}</td><td>${share}%</td></tr>`;
  }).join('');
}

function statusBadge(status) {
  const classes = { queued: 'badge-warning', preparing: 'badge-info', ready: 'badge-success', completed: 'badge-success', cancelled: 'badge-danger' };
  return `<span class="badge ${classes[status] || 'badge-muted'}">${escapeReportHtml(getStatusLabel(status))}</span>`;
}


function renderBulkSalesOrders(orders) {
  const tbody = document.getElementById('rpt-bulk-orders-tbody');
  const pagination = document.getElementById('bulk-sales-pagination');
  const count = document.getElementById('bulk-sales-orders-count');
  if (!tbody || !pagination || !count) return;
  const search = (document.getElementById('report-search')?.value || '').trim().toLowerCase();
  const rows = (Array.isArray(orders) ? orders : []).filter(order => !search || [
    order.request_number, order.customer_name, order.preparation_status, order.payment_status
  ].some(value => String(value || '').toLowerCase().includes(search)));
  const totalRecords = rows.length;
  const totalPages = Math.ceil(totalRecords / BULK_SALES_PAGE_SIZE);
  bulkSalesOrdersPage = Math.min(Math.max(1, bulkSalesOrdersPage), Math.max(1, totalPages));
  const firstRecord = totalRecords ? ((bulkSalesOrdersPage - 1) * BULK_SALES_PAGE_SIZE) + 1 : 0;
  const lastRecord = Math.min(bulkSalesOrdersPage * BULK_SALES_PAGE_SIZE, totalRecords);
  count.textContent = totalRecords ? `${firstRecord}–${lastRecord} of ${totalRecords} orders` : '0 orders';
  const pageRows = rows.slice((bulkSalesOrdersPage - 1) * BULK_SALES_PAGE_SIZE, bulkSalesOrdersPage * BULK_SALES_PAGE_SIZE);
  tbody.innerHTML = pageRows.length ? pageRows.map(order => {
    const paidAt = order.paid_at ? formatDateTime(order.paid_at) : '—';
    const pickup = [order.pickup_date || '', order.pickup_time || ''].filter(Boolean).join(' ') || '—';
    return `<tr><td>${escapeReportHtml(order.request_number || '—')}</td><td>${escapeReportHtml(order.customer_name || '—')}</td><td>${escapeReportHtml(paidAt)}</td><td>${escapeReportHtml(pickup)}</td><td>${Number(order.total_cups || 0)}</td><td>${formatRM(order.revenue || 0)}</td><td>${escapeReportHtml(getStatusLabel(order.payment_status || 'paid'))}</td><td>${escapeReportHtml(getStatusLabel(order.preparation_status || 'not started'))}</td></tr>`;
  }).join('') : '<tr><td colspan="8"><div class="empty-state"><div class="empty-desc">No verified Bulk Sales match this search and period.</div></div></td></tr>';
  pagination.innerHTML = totalPages > 1
    ? `<button class="pagination-btn" onclick="goToBulkSalesPage(${bulkSalesOrdersPage - 1})" ${bulkSalesOrdersPage === 1 ? 'disabled' : ''}>Previous</button><span>Page ${bulkSalesOrdersPage} of ${totalPages}</span><button class="pagination-btn" onclick="goToBulkSalesPage(${bulkSalesOrdersPage + 1})" ${bulkSalesOrdersPage === totalPages ? 'disabled' : ''}>Next</button>`
    : '';
}

function goToBulkSalesPage(page) {
  bulkSalesOrdersPage = Math.max(1, Number(page) || 1);
  renderBulkSalesOrders(reportData?.bulk_sales?.orders || []);
}

function renderOrderHistory(orders) {
  const totalRecords = Number(reportData.orders_total_count || 0);
  const page = Number(reportData.orders_page || 1);
  const pageSize = 5;
  const firstRecord = totalRecords ? ((page - 1) * pageSize) + 1 : 0;
  const lastRecord = Math.min(page * pageSize, totalRecords);
  document.getElementById('order-history-count').textContent = totalRecords ? `${firstRecord}–${lastRecord} of ${totalRecords} orders` : '0 orders';
  document.getElementById('order-history-tbody').innerHTML = orders.length ? orders.map(order => {
    const items = (order.items || []).map(item => `${escapeReportHtml(item.name)} ×${Number(item.quantity || 0)}`).join(', ');
    return `<tr><td>${escapeReportHtml(order.order_number || `#${order.id}`)}</td><td>${escapeReportHtml(order.customer_name)}</td><td>${escapeReportHtml(order.customer_phone)}</td><td>${items || '—'}</td><td>${order.pickup_mode === 'schedule' ? 'Scheduled' : 'ASAP'}</td><td>${formatRM(order.total)}</td><td>${formatDateTime(order.created_at)}</td><td>${statusBadge(order.status)}</td><td>${escapeReportHtml(getStatusLabel(order.payment_status || 'unknown'))}</td><td>${escapeReportHtml(order.toyyibpay_bill_code || '—')}</td><td>${escapeReportHtml(order.payment_reference || '—')}</td></tr>`;
  }).join('') : getEmptyMessage(11);
}

function renderPagination() {
  const container = document.getElementById('report-pagination');
  const totalPages = Number(reportData?.orders_total_pages || 0);
  const page = Number(reportData?.orders_page || 1);
  if (totalPages <= 1) { container.innerHTML = ''; return; }
  container.innerHTML = `<button class="pagination-btn" onclick="goToReportPage(${page - 1})" ${page === 1 ? 'disabled' : ''}>Previous</button><span>Page ${page} of ${totalPages}</span><button class="pagination-btn" onclick="goToReportPage(${page + 1})" ${page === totalPages ? 'disabled' : ''}>Next</button>`;
}

function reloadReports() {
  bulkSalesOrdersPage = 1;
  hideReportsError();
  setLoadingState(true);
  loadReports().catch(error => { console.error('[Admin Reports] Failed to load report:', error); showReportsError(`Unable to load reports: ${error.message}`); }).finally(() => setLoadingState(false));
}

function setPeriod(period) {
  if (!['daily', 'weekly', 'monthly', 'custom'].includes(period)) return;
  currentPeriod = period;
  document.querySelectorAll('.tab-btn[data-period]').forEach(button => button.classList.toggle('active', button.dataset.period === period));
  const range = period === 'custom' ? getSelectedDateRange() : getPeriodDates(period);
  if (!range.error) {
    document.getElementById('report-start-date').value = range.start;
    document.getElementById('report-end-date').value = addDays(range.end, -1);
  }
  reloadReports();
}

function applyReportFilters() {
  bulkSalesOrdersPage = 1;
  currentPeriod = 'custom';
  document.querySelectorAll('.tab-btn[data-period]').forEach(button => button.classList.toggle('active', false));
  clearTimeout(reportFilterTimeout);
  reportFilterTimeout = setTimeout(reloadReports, 250);
}

function goToReportPage(page) {
  const totalPages = Number(reportData?.orders_total_pages || 0);
  if (page < 1 || page > totalPages) return;
  const range = getReportRange();
  const client = getReportsSupabaseClient();
  if (!client || range.error) return;
  const requestId = ++reportRequestId;
  setLoadingState(true);
  client.rpc('get_admin_reports', getRpcParams(range, page)).then(({ data, error }) => {
    if (error) throw error;
    if (requestId !== reportRequestId) return;
    // Pagination only refreshes normal order-history rows. Preserve the separately
    // loaded Bulk Sales payload so renderReports() can continue rendering combined KPIs.
    const existingBulkSales = reportData?.bulk_sales || {};
    const existingBulkPreviousSales = reportData?.bulk_previous_sales || {};
    reportData = {
      ...(data || {}),
      bulk_sales: existingBulkSales,
      bulk_previous_sales: existingBulkPreviousSales
    };
    renderReports(range);
  }).catch(error => showReportsError(`Unable to load report page: ${error.message}`)).finally(() => setLoadingState(false));
}

function subscribeToReportChanges() {
  const client = getReportsSupabaseClient();
  if (!client?.channel) return;
  reportsRealtimeChannel = client.channel('admin-reports-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => { clearTimeout(reportRefreshTimeout); reportRefreshTimeout = setTimeout(reloadReports, 400); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, () => { clearTimeout(reportRefreshTimeout); reportRefreshTimeout = setTimeout(reloadReports, 400); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bulk_orders' }, () => { clearTimeout(reportRefreshTimeout); reportRefreshTimeout = setTimeout(reloadReports, 400); })
    .subscribe();
}

async function getAllReportOrders() {
  const range = getReportRange();
  if (range.error) throw new Error(range.error);
  const client = getReportsSupabaseClient();
  const pageSize = 100;
  const first = await client.rpc('get_admin_reports', getRpcParams(range, 1, pageSize));
  if (first.error) throw first.error;
  const allOrders = [...(first.data?.orders || [])];
  for (let page = 2; page <= Number(first.data?.orders_total_pages || 0); page += 1) {
    const result = await client.rpc('get_admin_reports', getRpcParams(range, page, pageSize));
    if (result.error) throw result.error;
    allOrders.push(...(result.data?.orders || []));
  }
  return allOrders;
}

function getExportFilterDescription() {
  const search = document.getElementById('report-search')?.value.trim();
  const filters = [];
  if (search) filters.push(`Search: ${search}`);
  return filters.length ? filters.join(' | ') : 'No order-detail search filters';
}

function getReportExportTimestamp() {
  return new Intl.DateTimeFormat('en-MY', { timeZone: REPORT_TIMEZONE, dateStyle: 'medium', timeStyle: 'medium' }).format(new Date()) + ' (' + REPORT_TIMEZONE + ')';
}

function getReportOrderRows(orders) {
  return orders.map(order => [
    order.order_number || `#${order.id}`,
    order.customer_name || '',
    order.customer_phone || '',
    (order.items || []).map(item => `${item.name} x${item.quantity}`).join('; '),
    order.pickup_mode === 'schedule' ? 'Scheduled' : 'ASAP',
    Number(order.total || 0),
    formatDateTime(order.created_at),
    getStatusLabel(order.status),
    getStatusLabel(order.payment_status || 'unknown'),
    order.toyyibpay_bill_code || '',
    order.payment_reference || ''
  ]);
}

function getReportSummaryRows() {
  const summary = reportData.summary || {};
  const range = getReportRange();
  return [
    ['Report period', document.getElementById('report-period-label').textContent],
    ['Export generated', getReportExportTimestamp()],
    ['Timezone', REPORT_TIMEZONE],
    ['Comparison period', range.error ? 'Unavailable' : `${range.previousStart} to ${addDays(range.previousEnd, -1)} (${REPORT_TIMEZONE})`],
    ['Combined Paid Sales (Normal + Bulk) (RM)', Number(summary.total_revenue || 0) + Number(reportData.bulk_sales?.summary?.revenue || 0)],
    ['All Normal Orders + Verified Paid Bulk Orders', Number(summary.total_orders || 0) + Number(reportData.bulk_sales?.summary?.paid_orders || 0)],
    ['Paid & Completed Normal + Verified Bulk Orders', Number(summary.completed_orders || 0) + Number(reportData.bulk_sales?.summary?.paid_orders || 0)],
    ['Cancelled Orders', Number(summary.cancelled_orders || 0)],
    ['Average Combined Paid Order Value', (() => { const count = Number(summary.completed_orders || 0) + Number(reportData.bulk_sales?.summary?.paid_orders || 0); return count ? (Number(summary.total_revenue || 0) + Number(reportData.bulk_sales?.summary?.revenue || 0)) / count : 0; })()],
    ['Top Item by Quantity', summary.top_item || '—'],
    [],
    ['Definitions'],
    ['Revenue definition', reportData.recognised_sales_definition || 'Only status=completed and payment_status=paid orders are included; subtotal before tax.'],
    ['Order-detail filters', getExportFilterDescription()],
    ['Filter scope', 'Order-detail status and search filters apply only to the Order Details sheet/table. Aggregate metrics use the selected report period.']
  ];
}

function appendStyledWorksheet(workbook, name, title, subtitle, headers, rows, options = {}) {
  const XLSX = window.XLSX;
  const matrix = [[title], [subtitle], [], headers, ...rows];
  const worksheet = XLSX.utils.aoa_to_sheet(matrix);
  const lastColumn = Math.max(headers.length - 1, 0);
  const headerRow = 3;
  const lastRow = Math.max(matrix.length - 1, headerRow);
  worksheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: lastColumn } }];
  worksheet['!cols'] = (options.widths || headers.map(() => 18)).map(wch => ({ wch }));
  worksheet['!rows'] = [{ hpt: 28 }, { hpt: 20 }, { hpt: 8 }, { hpt: 24 }];

  for (let c = 0; c <= lastColumn; c += 1) {
    const titleCell = XLSX.utils.encode_cell({ r: 0, c });
    const subtitleCell = XLSX.utils.encode_cell({ r: 1, c });
    const headerCell = XLSX.utils.encode_cell({ r: headerRow, c });
    if (c === 0) {
      worksheet[titleCell].s = {
        font: { name: 'Aptos Display', sz: 18, bold: true, color: { rgb: 'FFFFFF' } },
        fill: { patternType: 'solid', fgColor: { rgb: '1B4332' } },
        alignment: { vertical: 'center' }
      };
      worksheet[subtitleCell].s = {
        font: { name: 'Aptos', sz: 10, italic: true, color: { rgb: '52665A' } },
        alignment: { vertical: 'center' }
      };
    }
    worksheet[headerCell].s = {
      font: { name: 'Aptos', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { patternType: 'solid', fgColor: { rgb: '2D6A4F' } },
      alignment: { vertical: 'center', horizontal: 'left', wrapText: true },
      border: { bottom: { style: 'thin', color: { rgb: '1B4332' } } }
    };
  }
  for (let r = headerRow + 1; r <= lastRow; r += 1) {
    for (let c = 0; c <= lastColumn; c += 1) {
      const address = XLSX.utils.encode_cell({ r, c });
      const cell = worksheet[address];
      if (!cell) continue;
      cell.s = {
        font: { name: 'Aptos', sz: 10, color: { rgb: '26352C' } },
        fill: { patternType: 'solid', fgColor: { rgb: r % 2 === 0 ? 'F2F7F3' : 'FFFFFF' } },
        alignment: { vertical: 'center', wrapText: true },
        border: { bottom: { style: 'hair', color: { rgb: 'DCE7DF' } } }
      };
      if (options.currencyColumns?.includes(c)) cell.z = '"RM" #,##0.00';
      if (options.numberColumns?.includes(c)) cell.z = '#,##0';
    }
  }
  worksheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: headerRow, c: 0 }, e: { r: lastRow, c: lastColumn } }) };
  worksheet['!freeze'] = { xSplit: 0, ySplit: headerRow + 1, topLeftCell: 'A5', activePane: 'bottomLeft', state: 'frozen' };
  worksheet['!sheetViews'] = [{ showGridLines: false }];
  XLSX.utils.book_append_sheet(workbook, worksheet, name);
}

function getProductExportRows() {
  const products = mergeReportItems(reportData.top_items || [], reportData.bulk_sales?.top_items || []).slice(0, 10);
  const totalProductValue = products.reduce((sum, product) => sum + Number(product.revenue || 0), 0);
  return products.map(item => [
    item.name, Number(item.quantity || 0), Number(item.revenue || 0),
    totalProductValue ? Number(item.revenue || 0) / totalProductValue : 0
  ]);
}

function asyncExportFilename(extension) {
  const date = getKuchingDateParts();
  return 'mcoffee_report_' + currentPeriod + '_' + date.year + '-' + date.month + '-' + date.day + '.' + extension;
}

async function exportExcel() {
  if (!reportData) return showToast('Report data is still loading.', 'error');
  if (!hasExcelExportSupport()) return showToast('Excel report library is unavailable.', 'error');
  try {
    const orders = await getAllReportOrders();
    const workbook = window.XLSX.utils.book_new();
    const generated = getReportExportTimestamp();
    const period = document.getElementById('report-period-label').textContent;
    const summary = reportData.summary || {};
    const bulk = reportData.bulk_sales?.summary || {};
    const combinedRevenue = Number(summary.total_revenue || 0) + Number(bulk.revenue || 0);
    const combinedPaidOrders = Number(summary.completed_orders || 0) + Number(bulk.paid_orders || 0);

    appendStyledWorksheet(workbook, 'Report Summary', 'M COFFEE | SALES REPORT',
      'Reporting period: ' + period + ' | Generated: ' + generated,
      ['Metric', 'Value'], [
        ['Combined paid sales (Normal + Bulk)', combinedRevenue],
        ['Normal order revenue', Number(summary.total_revenue || 0)],
        ['Verified Bulk Sales', Number(bulk.revenue || 0)],
        ['All normal + verified paid bulk orders', Number(summary.total_orders || 0) + Number(bulk.paid_orders || 0)],
        ['Paid & completed normal + bulk orders', combinedPaidOrders],
        ['Cancelled normal orders', Number(summary.cancelled_orders || 0)],
        ['Average combined paid order value', combinedPaidOrders ? combinedRevenue / combinedPaidOrders : 0],
        ['Top item by quantity', summary.top_item || '—'],
        ['Report timezone', REPORT_TIMEZONE],
        ['Revenue definition', reportData.recognised_sales_definition || 'Completed and paid normal orders; subtotal before tax. Verified paid Bulk Sales are reported separately and included in combined totals.'],
        ['Order-detail filters', getExportFilterDescription()],
        ['Filter scope', 'Search and status filters apply to order-detail records. Aggregate metrics use the selected reporting period.']
      ], { widths: [48, 100], currencyColumns: [1] });

    appendStyledWorksheet(workbook, 'Bulk Sales Summary', 'M COFFEE | BULK SALES',
      'Verified bulk payments | ' + period, ['Metric', 'Value'], [
        ['Verified Bulk Sales (RM)', Number(bulk.revenue || 0)],
        ['Paid Bulk Orders', Number(bulk.paid_orders || 0)],
        ['Cups Sold', Number(bulk.total_cups || 0)],
        ['Recognition basis', 'Verified payment date (paid_at)']
      ], { widths: [38, 60], currencyColumns: [1] });

    appendStyledWorksheet(workbook, 'Bulk Order Details', 'M COFFEE | BULK ORDER DETAILS',
      'Verified bulk orders | ' + period,
      ['Request Number', 'Customer', 'Paid At', 'Pickup Date', 'Pickup Time', 'Cups', 'Bulk Sales (RM)', 'Preparation Status'],
      (reportData.bulk_sales?.orders || []).map(order => [
        order.request_number || '', order.customer_name || '', order.paid_at ? formatDateTime(order.paid_at) : '—',
        order.pickup_date || '', order.pickup_time || '', Number(order.total_cups || 0),
        Number(order.revenue || 0), getStatusLabel(order.preparation_status || 'not started')
      ]), { widths: [22, 26, 24, 16, 14, 10, 18, 22], currencyColumns: [6], numberColumns: [5] });

    appendStyledWorksheet(workbook, 'Order Status Summary', 'M COFFEE | ORDER STATUS',
      'Normal orders by current status | ' + period, ['Status', 'Order Count'],
      (reportData.status_breakdown || []).map(item => [getStatusLabel(item.status), Number(item.count || 0)]),
      { widths: [30, 18], numberColumns: [1] });

    appendStyledWorksheet(workbook, 'Product Performance', 'M COFFEE | PRODUCT PERFORMANCE',
      'Top 10 products by quantity | ' + period,
      ['Item', 'Quantity Sold', 'Completed Order Value (RM)', 'Share of Product Value'],
      getProductExportRows(), { widths: [34, 18, 28, 24], currencyColumns: [2], numberColumns: [1] });

    appendStyledWorksheet(workbook, 'Order Details', 'M COFFEE | ORDER HISTORY',
      'Normal orders | ' + period + ' | Payment and ToyyibPay references where stored',
      ['Order ID', 'Customer', 'Phone', 'Items', 'Type', 'Total (RM)', 'Date', 'Order Status', 'Payment Status', 'ToyyibPay Bill Code', 'Payment Reference'],
      orders.map(order => [
        order.order_number || '#' + order.id, order.customer_name || '', order.customer_phone || '',
        (order.items || []).map(item => item.name + ' x' + item.quantity).join('; '),
        order.pickup_mode === 'schedule' ? 'Scheduled' : 'ASAP', Number(order.total || 0),
        formatDateTime(order.created_at), getStatusLabel(order.status),
        getStatusLabel(order.payment_status || 'unknown'), order.toyyibpay_bill_code || '—',
        order.payment_reference || '—'
      ]), { widths: [20, 24, 18, 42, 14, 16, 24, 18, 18, 24, 24], currencyColumns: [5] });

    workbook.Props = { Title: 'M Coffee Sales Report', Subject: 'Sales report for ' + period, Author: 'M Coffee Admin Portal', CreatedDate: new Date() };
    window.XLSX.writeFile(workbook, asyncExportFilename('xlsx'));
    showToast('Formatted Excel report downloaded!', 'success');
  } catch (error) { showToast('Unable to export Excel: ' + error.message, 'error'); }
}

async function exportPDF() {
  if (!reportData) return showToast('Report data is still loading.', 'error');
  if (!window.jspdf?.jsPDF) return showToast('PDF export library is unavailable.', 'error');
  try {
    const orders = await getAllReportOrders();
    const jsPDF = window.jspdf.jsPDF;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const summary = reportData.summary || {};
    const bulk = reportData.bulk_sales?.summary || {};
    const combinedRevenue = Number(summary.total_revenue || 0) + Number(bulk.revenue || 0);
    const combinedPaidOrders = Number(summary.completed_orders || 0) + Number(bulk.paid_orders || 0);
    const period = document.getElementById('report-period-label').textContent;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 12;

    doc.setFillColor(27, 67, 50);
    doc.rect(0, 0, pageWidth, 25, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text('M COFFEE', margin, 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('ADMINISTRATION  /  SALES REPORT', margin, 17);
    doc.text('Generated ' + getReportExportTimestamp(), pageWidth - margin, 17, { align: 'right' });

    doc.setTextColor(27, 67, 50);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(19);
    doc.text('Sales Performance Overview', margin, 37);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(82, 102, 90);
    doc.text('Reporting period: ' + period + '  |  Timezone: ' + REPORT_TIMEZONE, margin, 44);

    const kpis = [
      ['COMBINED PAID SALES', 'RM ' + combinedRevenue.toFixed(2)],
      ['PAID & COMPLETED', String(combinedPaidOrders)],
      ['VERIFIED BULK SALES', 'RM ' + Number(bulk.revenue || 0).toFixed(2)],
      ['CANCELLED ORDERS', String(Number(summary.cancelled_orders || 0))]
    ];
    const gap = 5;
    const cardWidth = (pageWidth - margin * 2 - gap * 3) / 4;
    kpis.forEach((kpi, index) => {
      const x = margin + index * (cardWidth + gap);
      doc.setFillColor(242, 247, 243);
      doc.roundedRect(x, 50, cardWidth, 22, 2, 2, 'F');
      doc.setTextColor(82, 102, 90);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.text(kpi[0], x + 4, 58);
      doc.setTextColor(27, 67, 50);
      doc.setFontSize(13);
      doc.text(kpi[1], x + 4, 67);
    });

    doc.setTextColor(82, 102, 90);
    doc.setFontSize(8);
    doc.text('All normal orders + verified paid bulk orders: ' + (Number(summary.total_orders || 0) + Number(bulk.paid_orders || 0)) + '  |  Average combined paid order: RM ' + (combinedPaidOrders ? (combinedRevenue / combinedPaidOrders).toFixed(2) : '0.00'), margin, 80);
    doc.text('Recognition: normal sales include completed + paid orders; Bulk Sales include verified paid requests.', margin, 85);

    if (typeof doc.autoTable !== 'function') throw new Error('PDF table library is unavailable');
    const baseTable = {
      theme: 'grid',
      margin: { left: margin, right: margin, bottom: 17 },
      styles: { font: 'helvetica', fontSize: 7.5, cellPadding: 2.4, textColor: [38, 53, 44], lineColor: [220, 231, 223], lineWidth: 0.15, overflow: 'linebreak', valign: 'middle' },
      headStyles: { fillColor: [45, 106, 79], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.5 },
      alternateRowStyles: { fillColor: [242, 247, 243] },
      didDrawPage: function () {
        const pageNo = doc.internal.getCurrentPageInfo().pageNumber;
        doc.setFillColor(27, 67, 50);
        doc.rect(0, 0, pageWidth, 8, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(7);
        doc.text('M COFFEE  |  SALES REPORT', margin, 5.5);
        doc.setDrawColor(220, 231, 223);
        doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
        doc.setTextColor(82, 102, 90);
        doc.text('Confidential — Internal business report', margin, pageHeight - 7);
        doc.text('Page ' + pageNo, pageWidth - margin, pageHeight - 7, { align: 'right' });
      }
    };
    let y = 92;
    const addTable = (title, head, body, extra = {}) => {
      if (y > pageHeight - 35) { doc.addPage(); y = 17; }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(27, 67, 50);
      doc.text(title, margin, y);
      y += 3;
      doc.autoTable({
        ...baseTable, startY: y, head: [head],
        body: body.length ? body : [['No records for this reporting period.', ...Array(Math.max(0, head.length - 1)).fill('')]],
        ...extra
      });
      y = doc.lastAutoTable.finalY + 9;
    };

    addTable('BULK ORDER DETAILS',
      ['Request Number', 'Customer', 'Paid At', 'Pickup', 'Cups', 'Bulk Sales'],
      (reportData.bulk_sales?.orders || []).map(order => [
        order.request_number || '—', order.customer_name || '—',
        order.paid_at ? formatDateTime(order.paid_at) : '—',
        [order.pickup_date || '', order.pickup_time || ''].filter(Boolean).join(' ') || '—',
        Number(order.total_cups || 0), 'RM ' + Number(order.revenue || 0).toFixed(2)
      ]));
    addTable('NORMAL ORDER STATUS SUMMARY', ['Status', 'Order Count'],
      (reportData.status_breakdown || []).map(item => [getStatusLabel(item.status), Number(item.count || 0)]));
    addTable('TOP PRODUCT PERFORMANCE', ['Item', 'Quantity Sold', 'Completed Order Value', 'Share'],
      getProductExportRows().map(row => [row[0], row[1], 'RM ' + Number(row[2]).toFixed(2), (Number(row[3]) * 100).toFixed(1) + '%']));
    addTable('ORDER HISTORY & PAYMENT REFERENCES',
      ['Order ID', 'Customer', 'Items', 'Type', 'Total', 'Date', 'Order Status', 'Payment Status', 'ToyyibPay Bill', 'Payment Ref'],
      orders.map(order => [
        order.order_number || '#' + order.id, order.customer_name || '—',
        (order.items || []).map(item => item.name + ' x' + item.quantity).join(', ') || '—',
        order.pickup_mode === 'schedule' ? 'Scheduled' : 'ASAP',
        'RM ' + Number(order.total || 0).toFixed(2), formatDateTime(order.created_at),
        getStatusLabel(order.status), getStatusLabel(order.payment_status || 'unknown'),
        order.toyyibpay_bill_code || '—', order.payment_reference || '—'
      ]),
      { styles: { ...baseTable.styles, fontSize: 6.5, cellPadding: 1.8 }, horizontalPageBreak: true, horizontalPageBreakRepeat: [0, 1] });

    const pageCount = doc.internal.getNumberOfPages();
    for (let page = 1; page <= pageCount; page += 1) {
      doc.setPage(page);
      doc.setTextColor(82, 102, 90);
      doc.setFontSize(7);
      doc.text('Page ' + page + ' of ' + pageCount, pageWidth - margin, pageHeight - 7, { align: 'right' });
    }
    doc.save(asyncExportFilename('pdf'));
    showToast('Designed PDF report downloaded!', 'success');
  } catch (error) { showToast('Unable to export PDF: ' + error.message, 'error'); }
}

document.addEventListener('DOMContentLoaded', async () => {
  if (window.supabaseAuthReady) await window.supabaseAuthReady;

  try {
    const user = await requireReportsAdminAccess();
    if (!user) return;

    document.body.classList.remove('reports-auth-pending');
    createSidebar('reports');
    setHeaderDate();
    if (typeof Chart === 'undefined') {
      showReportsError('Charts are unavailable because the Chart.js library could not be loaded.');
    } else {
      Chart.defaults.color = '#7A9E8A';
      Chart.defaults.borderColor = 'rgba(27,67,50,0.07)';
      Chart.defaults.font.family = "'Inter', sans-serif";
    }
    const initial = getPeriodDates('monthly');
    document.getElementById('report-start-date').value = initial.start;
    document.getElementById('report-end-date').value = addDays(initial.end, -1);
    setPeriod('monthly');
    subscribeToReportChanges();
  } catch (error) {
    document.body.classList.remove('reports-auth-pending');
    showReportsError(`Unable to authorize Reports: ${error.message}`);
    setExportButtonsDisabled(true);
  }
});
