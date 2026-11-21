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
let selectedReportingPeriod = 'today';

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

async function requireAdminAccess() { return requireActiveAdmin(); }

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
  const periodDays = {
    today: 1,
    yesterday: 1,
    last7: 7,
    last30: 30
  };
  const days = periodDays[selectedReportingPeriod] || 1;
  const end = selectedReportingPeriod === 'yesterday'
    ? today
    : addDays(today, 1);
  const start = selectedReportingPeriod === 'yesterday'
    ? addDays(today, -1)
    : addDays(end, -days);

  return {
    start,
    end,
    previousStart: addDays(start, -days),
    previousEnd: start
  };
}

function getReportingPeriodLabel() {
  const labels = {
    today: 'Today',
    yesterday: 'Yesterday',
    last7: 'Last 7 Days',
    last30: 'Last 30 Days'
  };
  return labels[selectedReportingPeriod] || labels.today;
}

function updateKpiLabels() {
  const suffix = selectedReportingPeriod === 'today'
    ? 'Today'
    : `(${getReportingPeriodLabel()})`;

  const labels = {
    'kpi-revenue-label': `Completed Sales ${suffix}`,
    'kpi-orders-label': `Orders ${suffix}`,
    'kpi-customers-label': `Customers ${suffix}`
  };

  Object.entries(labels).forEach(([id, label]) => {
    const element = document.getElementById(id);
    if (element) element.textContent = label;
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

async function loadDashboardReport() {
  if (dashboardRequest) {
    return dashboardRequest;
  }

  const requestVersion = ++dashboardRequestVersion;
  dashboardRequest = (async () => {
    try {
      setDashboardStatus('Loading dashboard analytics...', true, false);

      const client = getDashboardClient();
      if (!client) {
        throw new Error('Supabase client is unavailable.');
      }

      const { data, error } = await client.rpc(
        'get_admin_reports',
        getDashboardRpcParams(getDashboardRange())
      );

      if (error) {
        throw error;
      }

      const report = validateDashboardResponse(data);
      await loadDailyGoalRevenue();
      if (requestVersion !== dashboardRequestVersion) {
        return dashboardReport;
      }
      dashboardReport = report;
      renderDashboard();
      setDashboardStatus('', false, false);
      return dashboardReport;
    } catch (error) {
      console.error('[Admin Dashboard]', error);
      setDashboardStatus(
        'Dashboard analytics are unavailable. Please retry.',
        true,
        true
      );
      throw error;
    } finally {
      dashboardRequest = null;
      if (dashboardRefreshPending) {
        dashboardRefreshPending = false;
        scheduleDashboardRefresh();
      }
    }
  })();

  return dashboardRequest;
}

async function loadDailyGoalRevenue() {
  const client = getDashboardClient();
  if (!client) {
    dashboardGoalRevenue = null;
    return;
  }

  try {
    const { data, error } = await client.rpc(
      'get_admin_reports',
      getDashboardRpcParams(getTodayRange())
    );

    if (error) throw error;

    const revenue = asFiniteNumber(data?.summary?.total_revenue);
    if (revenue === null) {
      throw new Error('Today revenue is missing from the reporting response.');
    }

    dashboardGoalRevenue = revenue;
  } catch (error) {
    dashboardGoalRevenue = null;
    console.warn('[Admin Dashboard] Daily goal revenue unavailable:', error.message);
  }
}

function renderDashboard() {
  const summary = dashboardReport.summary;
  const comparison = dashboardReport.comparison[0];

  updateKpiLabels();
  document.getElementById('kpi-revenue').textContent =
    formatDashboardMoney(summary.total_revenue);
  document.getElementById('kpi-orders').textContent =
    String(summary.total_orders);
  document.getElementById('kpi-customers').textContent =
    dashboardReport.customer_count === null
      ? '—'
      : String(dashboardReport.customer_count);
  document.getElementById('kpi-aov').textContent =
    formatDashboardMoney(summary.average_order_value);
  const statusCounts = Object.fromEntries((dashboardReport.status_breakdown || []).map(item => [item.status, Number(item.count || 0)]));
  const openOrders = (statusCounts.queued || 0) + (statusCounts.preparing || 0) + (statusCounts.ready || 0);
  document.getElementById('kpi-pending').textContent = String(openOrders);
  const openOrdersPanel = document.getElementById('pending-actions');
  if (openOrdersPanel) {
    openOrdersPanel.innerHTML = [
      ['Queued', statusCounts.queued || 0],
      ['Preparing', statusCounts.preparing || 0],
      ['Ready for pickup', statusCounts.ready || 0]
    ].map(([label,count]) => '<div class="pending-action-row"><span>'+label+'</span><strong>'+count+'</strong></div>').join('') +
      '<a class="btn btn-ghost btn-sm" href="admin-orders.html">Open order management</a>';
  }

  renderComparison(comparison);
  renderRevenueGoal(dashboardGoalRevenue);
  initRevenueChart(selectedRevenueMode);
  initPopularChart();
  renderRecentOrders();
}

function renderComparison(comparison) {
  const current = asFiniteNumber(comparison?.selected_revenue);
  const previous = asFiniteNumber(comparison?.previous_revenue);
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
    ordersChange.textContent = 'All statuses included';
  }
}

function renderRevenueGoal(currentRevenue) {
  const input = document.getElementById('goal-input');
  const goal = Math.max(
    Number.parseFloat(input?.value || DEFAULT_REVENUE_GOAL)
      || DEFAULT_REVENUE_GOAL,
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

function updateGoal() {
  if (dashboardReport) {
    renderRevenueGoal(dashboardGoalRevenue);
  }
}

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
    ? dashboardReport.trend
    : dashboardReport.hourly_revenue;
  const subtitle = document.getElementById('revenue-chart-subtitle');

  if (subtitle) {
    subtitle.textContent = selectedRevenueMode === 'hourly'
      ? 'Revenue by Hour of Day (Asia/Kuching)'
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
      labels: points.map(point => point.label),
      datasets: [{
        label: 'Revenue (RM)',
        data: points.map(point => Number(point.revenue || 0)),
        fill: true,
        backgroundColor: gradient,
        borderColor: '#52B788',
        borderWidth: 2.5,
        pointBackgroundColor: '#52B788',
        pointRadius: 4,
        pointHoverRadius: 6,
        tension: 0.4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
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

function switchRevChart(mode) {
  document.getElementById('btn-daily')
    .classList.toggle('active', mode === 'daily');
  document.getElementById('btn-hourly')
    .classList.toggle('active', mode === 'hourly');
  initRevenueChart(mode);
}

function initPopularChart() {
  const canvas = document.getElementById('popularChart');
  const empty = document.getElementById('popular-empty');
  if (!canvas || !dashboardReport) return;

  const items = dashboardReport.top_items.slice(0, 5);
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

  if (!dashboardReport.orders.length) {
    appendTextElement(container, 'div', 'empty-state', 'No orders found');
    return;
  }

  dashboardReport.orders.slice(0, 5).forEach(order => {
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
    badge.textContent = String(order.status || 'unknown');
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
  dashboardRefreshTimer = setTimeout(() => {
    if (dashboardRequest) {
      dashboardRefreshPending = true;
      return;
    }
    loadDashboardReport().catch(() => {});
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

  const tables = ['orders', 'order_items'];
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

      const user = await requireAdminAccess();
      if (!user) return;
      dashboardAuthorizedUserId = user.id;

      Chart.defaults.color = '#7A9E8A';
      Chart.defaults.borderColor = 'rgba(27,67,50,0.07)';
      Chart.defaults.font.family = "'Inter', sans-serif";

      await loadDashboardReport();
      await subscribeToDashboardChanges();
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
  document.getElementById('dashboard-retry')?.addEventListener(
    'click',
    () => loadDashboardReport().catch(() => {})
  );
  document.getElementById('dashboard-refresh')?.addEventListener(
    'click',
    () => loadDashboardReport().catch(() => {})
  );
  document.getElementById('dashboard-period')?.addEventListener(
    'change',
    event => {
      selectedReportingPeriod = event.target.value;
      updateKpiLabels();
      loadDashboardReport().catch(() => {});
    }
  );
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
