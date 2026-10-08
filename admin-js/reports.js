// M Coffee Admin - Supabase-backed reports

const REPORT_STATUSES = ['queued', 'preparing', 'ready', 'completed', 'cancelled'];
let currentPeriod = 'daily';
let reportData = null;
let rptChart;
let monthlyChart;
let reportsRealtimeChannel = null;

function getReportsSupabaseClient() {
  if (window.supabaseClient && typeof window.supabaseClient.rpc === 'function') return window.supabaseClient;
  if (window.supabase && typeof window.supabase.rpc === 'function') return window.supabase;
  return null;
}

function escapeReportHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getPeriodRange(period) {
  const now = new Date();
  const start = new Date(now);
  if (period === 'daily') {
    start.setHours(0, 0, 0, 0);
  } else if (period === 'weekly') {
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  } else {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  }
  return { start: start.toISOString(), end: now.toISOString() };
}

function setLoadingState(isLoading) {
  document.querySelectorAll('.report-data').forEach(element => {
    element.style.opacity = isLoading ? '0.45' : '1';
  });
  document.getElementById('reports-loading').hidden = !isLoading;
}

function showReportsError(message) {
  const errorState = document.getElementById('reports-error');
  errorState.textContent = message;
  errorState.hidden = false;
}

function hideReportsError() {
  document.getElementById('reports-error').hidden = true;
}

function getEmptyMessage() {
  return '<tr><td colspan="6"><div class="empty-state"><div class="empty-title">No sales data</div><div class="empty-desc">There are no orders in the selected period.</div></div></td></tr>';
}

async function loadReports() {
  const client = getReportsSupabaseClient();
  if (!client) throw new Error('Supabase client is unavailable');

  const range = getPeriodRange(currentPeriod);
  const { data, error } = await client.rpc('get_admin_reports', {
    p_start_date: range.start,
    p_end_date: range.end
  });
  if (error) throw error;

  reportData = data || {
    summary: {},
    trend: [],
    status_breakdown: [],
    peak_hours: [],
    top_items: [],
    orders: [],
    comparison: []
  };
  renderReports();
}

function renderReports() {
  const summary = reportData.summary || {};
  document.getElementById('rpt-total-revenue').textContent = formatRM(summary.total_revenue || 0);
  document.getElementById('rpt-total-orders').textContent = Number(summary.total_orders || 0);
  document.getElementById('rpt-avg-order').textContent = formatRM(summary.average_order_value || 0);
  document.getElementById('rpt-top-item').textContent = summary.top_item || '—';

  const labels = { daily: 'Today', weekly: 'This Week', monthly: 'This Month' };
  document.getElementById('report-period-label').textContent = labels[currentPeriod];
  renderRevenueChart(reportData.trend || []);
  renderPeakBars(reportData.peak_hours || []);
  renderMonthlyComparison(reportData.comparison || []);
  renderSalesByItem(reportData.top_items || []);
  renderOrderHistory(reportData.orders || []);
}

function renderRevenueChart(trend) {
  const canvas = document.getElementById('rpt-revenue-chart');
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 0, 180);
  gradient.addColorStop(0, 'rgba(82,183,136,0.3)');
  gradient.addColorStop(1, 'rgba(82,183,136,0)');
  if (rptChart) rptChart.destroy();
  rptChart = new Chart(context, {
    type: 'line',
    data: {
      labels: trend.map(point => point.label),
      datasets: [{ label: 'Revenue (RM)', data: trend.map(point => Number(point.revenue || 0)), fill: true, backgroundColor: gradient, borderColor: '#2D6A4F', borderWidth: 2.5, pointBackgroundColor: '#2D6A4F', pointRadius: 4, tension: 0.4 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: context => ` RM ${Number(context.parsed.y || 0).toFixed(2)}` } } }, scales: { x: { grid: { color: 'rgba(27,67,50,0.06)' }, ticks: { color: '#7A9E8A' } }, y: { grid: { color: 'rgba(27,67,50,0.06)' }, ticks: { color: '#7A9E8A', callback: value => `RM ${value}` } } } }
  });
}

function renderPeakBars(peakHours) {
  const container = document.getElementById('peak-bars');
  const max = Math.max(...peakHours.map(point => Number(point.orders || 0)), 0);
  if (!max) {
    container.innerHTML = '<div class="empty-state" style="width:100%;"><div class="empty-desc">No orders in this period.</div></div>';
    return;
  }
  container.innerHTML = peakHours.map(point => {
    const orders = Number(point.orders || 0);
    const height = Math.max(4, Math.round((orders / max) * 76));
    return `<div class="peak-bar-wrap" title="${escapeReportHtml(point.label)}: ${orders} orders">
      ${orders === max ? '<span class="best-tag">PEAK</span>' : '<span style="height:16px;display:block;"></span>'}
      <div class="peak-bar" style="height:${height}px;${orders === max ? 'background:var(--green-accent);' : ''}"></div>
      <span class="peak-label">${escapeReportHtml(point.label)}</span>
    </div>`;
  }).join('');
}

function renderMonthlyComparison(comparison) {
  const context = document.getElementById('monthly-compare-chart').getContext('2d');
  if (monthlyChart) monthlyChart.destroy();
  monthlyChart = new Chart(context, {
    type: 'bar',
    data: {
      labels: comparison.map(point => point.label),
      datasets: [
        { label: 'Selected Period', data: comparison.map(point => Number(point.selected_revenue || 0)), backgroundColor: 'rgba(27,67,50,0.85)', borderRadius: 6, borderSkipped: false },
        { label: 'Previous Period', data: comparison.map(point => Number(point.previous_revenue || 0)), backgroundColor: 'rgba(82,183,136,0.55)', borderRadius: 6, borderSkipped: false }
      ]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { tooltip: { callbacks: { label: context => ` RM ${Number(context.parsed.y || 0).toFixed(2)}` } } }, scales: { x: { grid: { display: false } }, y: { ticks: { callback: value => `RM ${value}` } } } }
  });
}

function renderSalesByItem(items) {
  const tbody = document.getElementById('sales-by-item-tbody');
  if (!items.length) {
    tbody.innerHTML = getEmptyMessage();
    return;
  }
  const totalRevenue = items.reduce((sum, item) => sum + Number(item.revenue || 0), 0);
  tbody.innerHTML = items.map((item, index) => {
    const revenue = Number(item.revenue || 0);
    const share = totalRevenue ? (revenue / totalRevenue * 100).toFixed(1) : '0.0';
    return `<tr>
      <td style="color:var(--text-muted);font-size:0.8rem;">${index + 1}</td>
      <td style="font-weight:700;color:var(--text-primary);">${escapeReportHtml(item.name)}</td>
      <td><span class="badge badge-muted">${escapeReportHtml(item.category || '—')}</span></td>
      <td>${Number(item.quantity || 0)}</td>
      <td style="color:var(--green-accent);font-weight:700;">${formatRM(revenue)}</td>
      <td style="min-width:120px;"><div style="display:flex;align-items:center;gap:8px;"><div style="flex:1;height:6px;background:var(--surface-3);border-radius:3px;overflow:hidden;"><div style="width:${share}%;height:100%;background:var(--green-accent);border-radius:3px;"></div></div><span style="font-size:0.75rem;color:var(--text-muted);width:36px;text-align:right;">${share}%</span></div></td>
    </tr>`;
  }).join('');
}

function statusBadge(status) {
  const classes = { queued: 'badge-warning', preparing: 'badge-info', ready: 'badge-success', completed: 'badge-success', cancelled: 'badge-danger' };
  return `<span class="badge ${classes[status] || 'badge-muted'}" style="font-size:0.68rem;">${escapeReportHtml(status)}</span>`;
}

function renderOrderHistory(orders) {
  document.getElementById('order-history-count').textContent = `${orders.length} records`;
  document.getElementById('order-history-tbody').innerHTML = orders.length ? orders.map(order => {
    const items = (order.items || []).map(item => `${escapeReportHtml(item.name)} ×${Number(item.quantity || 0)}`).join(', ');
    return `<tr>
      <td style="font-family:monospace;color:var(--green-accent);font-weight:700;">${escapeReportHtml(order.order_number || `#${order.id}`)}</td>
      <td>${escapeReportHtml(order.customer_name)}</td>
      <td style="font-size:0.8rem;color:var(--text-muted);">${escapeReportHtml(order.customer_phone)}</td>
      <td style="max-width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${items || '—'}</td>
      <td><span class="badge ${order.pickup_mode === 'schedule' ? 'badge-info' : 'badge-muted'}">${order.pickup_mode === 'schedule' ? 'Scheduled' : 'ASAP'}</span></td>
      <td style="color:var(--green-accent);font-weight:700;">${formatRM(order.total)}</td>
      <td>${formatDateTime(order.created_at)}</td>
      <td>${statusBadge(order.status)}</td>
    </tr>`;
  }).join('') : getEmptyMessage();
}

function setPeriod(period) {
  if (!['daily', 'weekly', 'monthly'].includes(period)) return;
  currentPeriod = period;
  document.querySelectorAll('.tab-btn').forEach(button => button.classList.toggle('active', button.textContent.toLowerCase() === period));
  hideReportsError();
  setLoadingState(true);
  loadReports().catch(error => {
    console.error('[Admin Reports] Failed to load report:', error);
    showReportsError(`Unable to load reports: ${error.message}`);
  }).finally(() => setLoadingState(false));
}

function subscribeToReportChanges() {
  const client = getReportsSupabaseClient();
  if (!client?.channel) return;
  reportsRealtimeChannel = client.channel('admin-reports-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => setPeriod(currentPeriod))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, () => setPeriod(currentPeriod))
    .subscribe();
}

function csvEscape(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function exportCSV() {
  if (!reportData) return showToast('Report data is still loading.', 'error');
  const headers = ['Order ID', 'Customer', 'Phone', 'Items', 'Type', 'Total (RM)', 'Date', 'Status'];
  const rows = (reportData.orders || []).map(order => [
    order.order_number || `#${order.id}`, order.customer_name, order.customer_phone,
    (order.items || []).map(item => `${item.name} x${item.quantity}`).join('; '),
    order.pickup_mode === 'schedule' ? 'Scheduled' : 'ASAP',
    Number(order.total || 0).toFixed(2), order.created_at, order.status
  ]);
  const blob = new Blob([[headers, ...rows].map(row => row.map(csvEscape).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `mcoffee_report_${currentPeriod}_${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  showToast('CSV report downloaded!', 'success');
}

function exportPDF() {
  if (!reportData) return showToast('Report data is still loading.', 'error');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape' });
  const summary = reportData.summary || {};
  doc.setFillColor(11, 26, 18);
  doc.rect(0, 0, 297, 30, 'F');
  doc.setTextColor(82, 183, 136);
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('M Coffee — Sales Report', 14, 12);
  doc.setFontSize(10);
  doc.setTextColor(157, 191, 168);
  doc.text(`Period: ${document.getElementById('report-period-label').textContent} | Generated: ${new Date().toLocaleDateString('en-MY')}`, 14, 22);
  doc.setFontSize(11);
  doc.setTextColor(235, 244, 238);
  doc.text(`Revenue: RM ${Number(summary.total_revenue || 0).toFixed(2)} | Orders: ${Number(summary.total_orders || 0)} | Avg: RM ${Number(summary.average_order_value || 0).toFixed(2)}`, 14, 40);
  doc.autoTable({
    startY: 48,
    head: [['Order ID', 'Customer', 'Phone', 'Items', 'Type', 'Total (RM)', 'Date', 'Status']],
    body: (reportData.orders || []).map(order => [
      order.order_number || `#${order.id}`, order.customer_name, order.customer_phone,
      (order.items || []).map(item => `${item.name} x${item.quantity}`).join(', '),
      order.pickup_mode === 'schedule' ? 'Scheduled' : 'ASAP',
      `RM ${Number(order.total || 0).toFixed(2)}`, formatDateTime(order.created_at), order.status
    ]),
    styles: { fontSize: 8, textColor: [157, 191, 168], fillColor: [22, 43, 30] },
    headStyles: { fillColor: [27, 67, 50], textColor: [82, 183, 136], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [28, 51, 38] },
    theme: 'grid'
  });
  doc.save(`mcoffee_report_${currentPeriod}_${new Date().toISOString().slice(0, 10)}.pdf`);
  showToast('PDF report downloaded!', 'success');
}

document.addEventListener('DOMContentLoaded', async () => {
  createSidebar('reports');
  setHeaderDate();
  Chart.defaults.color = '#7A9E8A';
  Chart.defaults.borderColor = 'rgba(27,67,50,0.07)';
  Chart.defaults.font.family = "'Inter', sans-serif";
  if (window.supabaseAuthReady) await window.supabaseAuthReady;
  setPeriod('daily');
  subscribeToReportChanges();
});
