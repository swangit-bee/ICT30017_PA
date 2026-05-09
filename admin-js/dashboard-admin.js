// ── M Coffee Admin — Dashboard JS ──

let dashboardOrders = [];
const ADMIN_EMAIL = 'admin@gmail.com';

function normalizeDashboardOrder(order) {
  return {
    customerName: order.customerName || order.customer_name || 'Customer',
    items: order.items || [],
    total: Number(order.total || order.total_price || 0),
    status: order.status || 'pending'
  };
}

async function requireAdminAccess() {
  const sessionResult = await supabase.auth.getSession();
  const session = sessionResult?.data?.session;

  if (!session || !session.user) {
    window.location.href = 'login.html';
    return null;
  }

  const sessionEmail = String(session.user.email || '').toLowerCase();
  if (sessionEmail === ADMIN_EMAIL) {
    window.currentUser = session.user;
    window.currentUser.role = 'admin';
    return session.user;
  }

  const role = window.currentUser?.role;
  if (role === 'admin') {
    return session.user;
  }

  const { data: employee, error } = await supabase
    .from('employees')
    .select('role, status')
    .eq('id', session.user.id)
    .maybeSingle();

  if ((!employee || error) && session.user.email) {
    const { data: employeeByEmail, error: employeeByEmailError } = await supabase
      .from('employees')
      .select('role, status')
      .eq('email', session.user.email)
      .maybeSingle();

    if (!employeeByEmailError && employeeByEmail && employeeByEmail.role === 'admin') {
      window.currentUser = session.user;
      window.currentUser.role = employeeByEmail.role;
      return session.user;
    }
  }

  if (error || !employee || employee.role !== 'admin') {
    await supabase.auth.signOut();
    window.location.href = 'login.html';
    return null;
  }

  window.currentUser = session.user;
  window.currentUser.role = employee.role;
  return session.user;
}

document.addEventListener('DOMContentLoaded', () => {
  createSidebar('dashboard');
  setHeaderDate();

  requireAdminAccess().then(user => {
    if (!user) return;

    Chart.defaults.color = '#7A9E8A';
    Chart.defaults.borderColor = 'rgba(27,67,50,0.07)';
    Chart.defaults.font.family = "'Inter', sans-serif";
    
    // Load orders from Supabase
    loadData('orders', MOCK.orders, (orders) => {
      dashboardOrders = Array.isArray(orders) ? orders.map(normalizeDashboardOrder) : Object.values(orders || {}).map(normalizeDashboardOrder);
      renderRecentOrders();
      initRevenueChart('daily');
      initPopularChart();
      initOrderTypeChart();
      initGoalTracker();
      // Real-time updates for recent orders
      watchData('orders', (updatedOrders) => {
        dashboardOrders = Array.isArray(updatedOrders) ? updatedOrders.map(normalizeDashboardOrder) : Object.values(updatedOrders || {}).map(normalizeDashboardOrder);
        renderRecentOrders();
      });
    });
  });
});

// ── Goal Tracker ───────────────────────────────
const CURRENT_REVENUE = 800.50;
function initGoalTracker() { updateGoal(1500); }
function updateGoal(goal) {
  goal = parseFloat(goal) || 1500;
  const pct = Math.min((CURRENT_REVENUE / goal) * 100, 100);
  const remaining = Math.max(goal - CURRENT_REVENUE, 0);
  const isAchieved = CURRENT_REVENUE >= goal;

  document.getElementById('goal-bar').style.width = pct.toFixed(1) + '%';
  document.getElementById('goal-bar').style.background = isAchieved
    ? 'linear-gradient(90deg,#2D6A4F,#52B788)' : 'linear-gradient(90deg,var(--green-primary),var(--green-accent))';
  document.getElementById('goal-pct-label').textContent = pct.toFixed(1) + '%';
  document.getElementById('goal-pct-label').style.color = isAchieved ? 'var(--success)' : 'var(--text-primary)';
  document.getElementById('goal-current').textContent = formatRM(CURRENT_REVENUE);
  document.getElementById('goal-remaining').textContent = isAchieved ? '🎉 Goal achieved!' : formatRM(remaining) + ' to go';
  document.getElementById('goal-target-label').textContent = 'Goal: ' + formatRM(goal);
  document.getElementById('goal-subtitle').textContent = isAchieved
    ? '🎉 Daily goal achieved! Great work today.' : `${pct.toFixed(1)}% of today's goal reached.`;
}

// ── Recent Orders ──────────────────────────────
function renderRecentOrders() {
  const container = document.getElementById('recent-orders-list');
  const recent = dashboardOrders.slice(0, 5);
  const statusMap = {
    pending:   { cls: 'badge-warning', label: 'Pending' },
    approved:  { cls: 'badge-success', label: 'Approved' },
    rejected:  { cls: 'badge-danger',  label: 'Rejected' },
    completed: { cls: 'badge-info',    label: 'Completed' }
  };
  container.innerHTML = recent.map(o => {
    const s = statusMap[o.status] || statusMap.pending;
    const itemNames = Array.isArray(o.items)
      ? o.items.map(i => `${i.name || i.item_name || 'Item'} x${i.qty || i.quantity || 1}`).join(', ')
      : '';
    return `
      <div class="recent-order-row">
        <div class="order-icon"><i class="fas fa-coffee"></i></div>
        <div class="order-meta">
          <div class="order-name">${o.customerName} <span class="badge ${s.cls}" style="font-size:0.65rem;padding:2px 7px;">${s.label}</span></div>
          <div class="order-items-text">${itemNames}</div>
        </div>
        <div class="order-amount">${formatRM(o.total)}</div>
      </div>`;
  }).join('');
}

// ── Revenue Chart ──────────────────────────────
let revenueChart;
function initRevenueChart(mode) {
  const ctx = document.getElementById('revenueChart').getContext('2d');
  const d = mode === 'daily' ? MOCK.revenueByDay : MOCK.revenueByHour;
  const gradient = ctx.createLinearGradient(0, 0, 0, 200);
  gradient.addColorStop(0, 'rgba(82,183,136,0.35)');
  gradient.addColorStop(1, 'rgba(82,183,136,0)');

  if (revenueChart) revenueChart.destroy();
  revenueChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: d.labels,
      datasets: [{
        label: 'Revenue (RM)',
        data: d.data,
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
      plugins: { legend: { display: false }, tooltip: { backgroundColor: '#fff', borderColor: 'rgba(27,67,50,0.2)', borderWidth: 1, titleColor:'#132218', bodyColor:'#3A5C47', callbacks: { label: ctx => ' RM ' + ctx.parsed.y.toFixed(2) } } },
      scales: {
        x: { grid: { color: 'rgba(27,67,50,0.06)' }, ticks: { color: '#7A9E8A' } },
        y: { grid: { color: 'rgba(27,67,50,0.06)' }, ticks: { color: '#7A9E8A', callback: v => 'RM '+v } }
      }
    }
  });
}

function switchRevChart(mode) {
  document.getElementById('btn-daily').classList.toggle('active', mode === 'daily');
  document.getElementById('btn-hourly').classList.toggle('active', mode === 'hourly');
  initRevenueChart(mode);
}

// ── Popular Items Chart ────────────────────────
function initPopularChart() {
  const ctx = document.getElementById('popularChart').getContext('2d');
  new Chart(ctx, {
    type: 'bar',
    data: {
      labels: MOCK.popularItems.labels,
      datasets: [{
        label: 'Orders',
        data: MOCK.popularItems.data,
        backgroundColor: ['rgba(82,183,136,0.85)','rgba(82,183,136,0.7)','rgba(82,183,136,0.55)','rgba(82,183,136,0.4)','rgba(82,183,136,0.3)'],
        borderRadius: 6,
        borderSkipped: false
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { backgroundColor: '#fff', borderColor: 'rgba(27,67,50,0.2)', borderWidth: 1, titleColor:'#132218', bodyColor:'#3A5C47' } },
      scales: {
        x: { grid: { color: 'rgba(27,67,50,0.06)' }, ticks: { color: '#7A9E8A' } },
        y: { grid: { display: false }, ticks: { color: '#3A5C47' } }
      }
    }
  });
}

// ── Order Type Doughnut ────────────────────────
function initOrderTypeChart() {
  const ctx = document.getElementById('orderTypeChart').getContext('2d');
  new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Scheduled', 'ASAP'],
      datasets: [{
        data: [MOCK.orderTypes.scheduled, MOCK.orderTypes.asap],
        backgroundColor: ['#52B788', '#F4A261'],
        borderColor: '#0B1A12',
        borderWidth: 3,
        hoverOffset: 6
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '72%',
      plugins: { legend: { display: false }, tooltip: { backgroundColor: '#fff', borderColor: 'rgba(27,67,50,0.2)', borderWidth: 1, titleColor:'#132218', bodyColor:'#3A5C47' } }
    }
  });
}
