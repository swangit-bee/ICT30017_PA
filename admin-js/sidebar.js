// ── M Coffee Admin — Sidebar Component ──

let currentSidebarPage = 'dashboard';
function applySidebarAccess(employee) {
  if (employee) window.currentUser = { ...(window.currentUser || {}), role: String(employee.role || '').toLowerCase(), employeeId: employee.employee_id || employee.id || window.currentUser?.employeeId, name: employee.name || window.currentUser?.name, dashboardAccess: employee.dashboard_access === true };
  createSidebar(currentSidebarPage);
}

function createSidebar(activePage) {
  currentSidebarPage = activePage || currentSidebarPage;
  const sidebarContainer = document.getElementById('sidebar-container');
  if (!sidebarContainer) return;

  const nav = [
    { id: 'dashboard', label: 'Dashboard',        icon: 'fa-chart-line',      href: 'admin-dashboard.html',  badge: null },
    { id: 'orders',    label: 'Order Management',   icon: 'fa-clipboard-check', href: 'admin-orders.html',     badge: null },
    { id: 'menu',      label: 'Menu Management',  icon: 'fa-utensils',        href: 'admin-menu.html',       badge: null },
    { id: 'customers', label: 'Customers',         icon: 'fa-users',           href: 'admin-customers.html',  badge: null },
    { id: 'staff',     label: 'Staff Management', icon: 'fa-id-badge',        href: 'admin-staff.html',      badge: null },
    { id: 'bulk-approvals', label: 'Bulk Approvals', icon: 'fa-boxes-stacked', href: 'admin-bulk-approval.html', badge: null },
    { id: 'reports',   label: 'Reports',           icon: 'fa-chart-bar',       href: 'admin-reports.html',    badge: null },
    { id: 'profit-loss', label: 'Profit & Loss',   icon: 'fa-file-invoice-dollar', href: 'admin-profit-loss.html', badge: null },
    { id: 'settings',  label: 'Settings',          icon: 'fa-gear',            href: 'admin-settings.html',   badge: null },
  ];

  const role = String(window.currentUser?.role || '').toLowerCase();
  const navHTML = nav.map(item => `
    <a href="${item.href}" class="nav-item ${activePage === item.id ? 'active' : ''}" id="nav-${item.id}">
      <span class="nav-icon"><i class="fas ${item.icon}"></i></span>
      <span>${item.label}</span>
      ${item.badge ? `<span class="nav-badge">${item.badge}</span>` : ''}
    </a>
  `).join('');

  const html = `
    <aside class="sidebar">
      <div class="sidebar-logo">
        <div class="logo-icon-wrap">
          <img class="logo-image" src="assets/images/Mcafe_logo.png" alt="M Café logo" />
        </div>
        <div>
          <div class="logo-name">M Café</div>
          <div class="logo-sub">Admin Panel</div>
        </div>
      </div>
      <nav class="sidebar-nav">
        <div class="nav-section-label">Main Menu</div>
        ${navHTML}
      </nav>
      <div class="sidebar-footer">
        <div class="sidebar-user">
          <div class="sidebar-user-avatar">AD</div>
          <div class="sidebar-user-info">
            <div class="sidebar-user-name">${window.currentUser?.name || 'Team Member'}</div>
            <div class="sidebar-user-role">${role === 'owner' ? 'Owner' : role === 'admin' ? 'Administrator' : role === 'staff' ? 'Authorized Staff' : 'Portal User'}</div>
          </div>
        </div>
        <button class="logout-btn" onclick="handleLogout()">
          <i class="fas fa-sign-out-alt"></i>
          <span>Logout</span>
        </button>
      </div>
    </aside>
  `;
  sidebarContainer.innerHTML = html;

  // mark body to indicate sidebar is present (used by CSS to set layout)
  document.body.classList.add('has-sidebar');

  // ── Inject mobile overlay ──
  // avoid adding duplicate overlay if sidebar is re-created
  if (!document.getElementById('sidebar-overlay')) {
    const overlay = document.createElement('div');
    overlay.className = 'sidebar-overlay';
    overlay.id = 'sidebar-overlay';
    overlay.addEventListener('click', closeMobileSidebar);
    document.body.appendChild(overlay);
  }

  // ── Inject hamburger into page header ──
  const headerRight = document.querySelector('.page-header-right');
  if (headerRight && !document.getElementById('hamburger-btn')) {
    const btn = document.createElement('button');
    btn.className = 'hamburger-btn';
    btn.id = 'hamburger-btn';
    btn.innerHTML = '<i class="fas fa-bars"></i>';
    btn.setAttribute('aria-label', 'Toggle menu');
    btn.addEventListener('click', toggleMobileSidebar);
    headerRight.prepend(btn);
  }
}

function handleLogout() {
  if (confirm('Are you sure you want to logout?')) {
    if (typeof supabase !== 'undefined' && supabase.auth && supabase.auth.signOut) {
      supabase.auth.signOut().finally(() => { window.location.href = 'Login.html'; });
    } else {
      window.location.href = 'Login.html';
    }
  }
}

// ── Mobile Sidebar Toggle ──
function toggleMobileSidebar() {
  const isOpen = document.body.classList.toggle('sidebar-mobile-open');
  const overlay = document.getElementById('sidebar-overlay');
  const btn = document.getElementById('hamburger-btn');
  if (overlay) overlay.classList.toggle('visible', isOpen);
  if (btn) btn.innerHTML = isOpen ? '<i class="fas fa-times"></i>' : '<i class="fas fa-bars"></i>';
}
function closeMobileSidebar() {
  document.body.classList.remove('sidebar-mobile-open');
  const overlay = document.getElementById('sidebar-overlay');
  const btn = document.getElementById('hamburger-btn');
  if (overlay) overlay.classList.remove('visible');
  if (btn) btn.innerHTML = '<i class="fas fa-bars"></i>';
}
// Close sidebar when nav link is clicked on mobile
document.addEventListener('click', e => {
  if (window.innerWidth <= 768 && e.target.closest('.nav-item')) {
    closeMobileSidebar();
  }
});
function setHeaderDate() {
  const el = document.getElementById('header-date');
  if (!el) return;
  const now = new Date();
  el.textContent = now.toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

// ── Toast Notifications ──
function showToast(message, type = 'success') {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const icon = type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-times-circle' : 'fa-info-circle';
  const color = type === 'success' ? 'var(--success)' : type === 'error' ? 'var(--danger)' : 'var(--info)';
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const iconEl = document.createElement('i');
  iconEl.className = `fas ${icon}`;
  iconEl.style.color = color;

  const messageEl = document.createElement('span');
  messageEl.textContent = String(message ?? '');

  toast.appendChild(iconEl);
  toast.appendChild(messageEl);
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

// ── Modal Helpers ──
function openModal(id) {
  document.getElementById(id).classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeModal(id) {
  document.getElementById(id).classList.remove('open');
  document.body.style.overflow = '';
}

// Close modal on overlay click
document.addEventListener('click', e => {
  if (e.target.classList.contains('modal-overlay')) {
    e.target.classList.remove('open');
    document.body.style.overflow = '';
  }
});

// ── Chart.js Default Theme ──
function applyChartDefaults() {
  if (typeof Chart === 'undefined') return;
  Chart.defaults.color = '#9DBFA8';
  Chart.defaults.borderColor = 'rgba(82,183,136,0.08)';
  Chart.defaults.font.family = "'Inter', sans-serif";
  Chart.defaults.font.size = 12;
}

// ── Format Currency ──
function formatRM(value) {
  return 'RM ' + Number(value).toFixed(2);
}

// ── Format Date ──
function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' });
}
function formatDateTime(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// ── Order ID generator (mock) ──
function generateOrderId() {
  return 'ORD-' + String(Math.floor(Math.random() * 900) + 100).padStart(3, '0');
}
