// ── M Coffee Admin — Customers JS ──

document.addEventListener('DOMContentLoaded', () => {
  createSidebar('customers');
  setHeaderDate();
  
  // Load orders from Firebase to build customer list
  loadFirebaseData('orders', MOCK.orders, () => {
    renderSummary();
    renderCustomers();

    // Rebuild customers on realtime updates
    watchFirebaseData('orders', data => {
      renderSummary();
      renderCustomers();
    });
  });
});

// ── Build customer list from orders ──
function buildCustomers() {
  const orders = window.DATA.orders || MOCK.orders;
  const orderArray = Array.isArray(orders) ? orders : Object.values(orders || {});
  const map = {};
  orderArray.forEach(o => {
    const key = o.phone;
    if (!map[key]) {
      map[key] = { name: o.customerName, phone: o.phone, orders: [], totalSpent: 0, lastOrder: o.orderDate };
    }
    map[key].orders.push(o);
    map[key].totalSpent += o.total;
    if (o.orderDate > map[key].lastOrder) map[key].lastOrder = o.orderDate;
  });
  return Object.values(map);
}

// ── Summary KPIs ──
function renderSummary() {
  const customers = buildCustomers();
  const totalRevenue = customers.reduce((s, c) => s + c.totalSpent, 0);
  const totalOrders  = MOCK.orders.length;
  document.getElementById('total-customers').textContent   = customers.length;
  document.getElementById('total-orders-kpi').textContent  = totalOrders;
  document.getElementById('total-revenue-kpi').textContent = formatRM(totalRevenue);
}

// ── Render Table ──
let expandedPhone = null;

function renderCustomers() {
  const search = document.getElementById('cust-search').value.toLowerCase();
  const customers = buildCustomers().filter(c =>
    c.name.toLowerCase().includes(search) || c.phone.includes(search)
  );
  document.getElementById('cust-count').textContent = `${customers.length} customer${customers.length !== 1 ? 's' : ''}`;

  const tbody = document.getElementById('customers-tbody');
  if (customers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-icon">👤</div><div class="empty-title">No customers found</div></div></td></tr>`;
    return;
  }

  tbody.innerHTML = customers.map(c => {
    const initials = c.name.split(' ').map(n => n[0]).slice(0,2).join('');
    const isOpen = expandedPhone === c.phone;
    const ordersHTML = c.orders.map(o => {
      const items = o.items.map(i => `${i.name} ×${i.qty}`).join(', ');
      const statusMap = { pending:'badge-warning', approved:'badge-success', rejected:'badge-danger', completed:'badge-info' };
      return `
        <tr>
          <td style="font-weight:700;color:var(--green-accent);font-family:monospace;">${o.id}</td>
          <td>${items}</td>
          <td>${formatRM(o.total)}</td>
          <td>${formatDate(o.orderDate)}</td>
          <td>${o.scheduledTime ? formatDateTime(o.scheduledTime) : 'ASAP'}</td>
          <td><span class="badge ${statusMap[o.status]||'badge-muted'}" style="font-size:0.68rem;">${o.status}</span></td>
        </tr>`;
    }).join('');

    return `
      <tr>
        <td style="padding:10px 16px;width:40px;">
          <button class="expand-btn ${isOpen ? 'open' : ''}" onclick="toggleExpand('${c.phone}')">
            <i class="fas fa-chevron-down"></i>
          </button>
        </td>
        <td>
          <div style="display:flex;align-items:center;gap:10px;">
            <div class="cust-avatar">${initials}</div>
            <span style="font-weight:600;color:var(--text-primary);">${c.name}</span>
          </div>
        </td>
        <td><i class="fas fa-phone" style="font-size:0.7rem;margin-right:5px;color:var(--text-muted);"></i>${c.phone}</td>
        <td><strong style="color:var(--text-primary);">${c.orders.length}</strong></td>
        <td style="color:var(--green-accent);font-weight:700;">${formatRM(c.totalSpent)}</td>
        <td>${formatDate(c.lastOrder)}</td>
        <td>
          <button class="btn btn-ghost btn-sm" onclick="toggleExpand('${c.phone}')">
            <i class="fas fa-history"></i> Orders
          </button>
        </td>
      </tr>
      ${isOpen ? `
      <tr class="expand-row">
        <td colspan="7">
          <div class="expand-inner">
            <div class="section-label" style="padding:10px 0 6px;">Order History (${c.orders.length})</div>
            <table class="mini-orders-table">
              <thead><tr><th>Order ID</th><th>Items</th><th>Total</th><th>Order Date</th><th>Pickup Time</th><th>Status</th></tr></thead>
              <tbody>${ordersHTML}</tbody>
            </table>
          </div>
        </td>
      </tr>` : ''}
    `;
  }).join('');
}

function toggleExpand(phone) {
  expandedPhone = expandedPhone === phone ? null : phone;
  renderCustomers();
}
