// ── M Coffee Admin — Order Approval JS ──
// Only shows SCHEDULED orders (type === 'scheduled')

let fullOrders = [];
let orders = [];
let activeTab = 'pending';
let reschedulingId = null;
let rejectingId = null;

function persistOrders(successMsg, errorMsg) {
  const ordersObj = {};
  fullOrders.forEach(item => { ordersObj[item.id] = item; });
  setFirebaseData('orders', ordersObj, ok => {
    if (ok) showToast(successMsg, 'success');
    else showToast(errorMsg, 'error');
  });
}

document.addEventListener('DOMContentLoaded', () => {
  createSidebar('orders');
  setHeaderDate();
  
  // Load orders from Firebase
  loadFirebaseData('orders', MOCK.orders, () => {
    const allOrders = window.DATA.orders || MOCK.orders;
    fullOrders = Array.isArray(allOrders) ? allOrders : Object.values(allOrders || {});
    orders = fullOrders.filter(o => o.type === 'scheduled');
    renderStats();
    renderOrders();

    // Watch for real-time updates
    watchFirebaseData('orders', data => {
      const updated = data || MOCK.orders;
      fullOrders = Array.isArray(updated) ? updated : Object.values(updated || {});
      orders = fullOrders.filter(o => o.type === 'scheduled');
      renderStats();
      renderOrders();
    });
  });
});

// ── Stats Pills ────────────────────────────────
function renderStats() {
  const counts = { pending: 0, approved: 0, rejected: 0 };
  orders.forEach(o => { if (counts[o.status] !== undefined) counts[o.status]++; });
  document.getElementById('stats-row').innerHTML = `
    <div class="stat-pill"><span class="stat-num" style="color:var(--warning)">${counts.pending}</span> Pending Approval</div>
    <div class="stat-pill"><span class="stat-num" style="color:var(--success)">${counts.approved}</span> Approved</div>
    <div class="stat-pill"><span class="stat-num" style="color:var(--danger)">${counts.rejected}</span> Rejected</div>
    <div class="stat-pill"><span class="stat-num" style="color:var(--text-primary)">${orders.length}</span> Total Scheduled</div>
  `;
}

// ── Tab ────────────────────────────────────────
function setTab(tab) {
  activeTab = tab;
  document.querySelectorAll('.tab-btn').forEach((b, i) => {
    b.classList.toggle('active', ['pending','approved','rejected','all'][i] === tab);
  });
  renderOrders();
}

// ── Render Cards ───────────────────────────────
function renderOrders() {
  const search = document.getElementById('order-search').value.toLowerCase();
  let filtered = orders.filter(o => {
    const matchTab = activeTab === 'all' || o.status === activeTab;
    const matchSearch = o.customerName.toLowerCase().includes(search) || o.id.toLowerCase().includes(search);
    return matchTab && matchSearch;
  });

  const grid = document.getElementById('orders-grid');
  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="empty-icon">📋</div><div class="empty-title">No orders found</div><div class="empty-desc">No ${activeTab === 'all' ? '' : activeTab} scheduled orders at the moment.</div></div>`;
    return;
  }

  const statusMap = {
    pending:   { cls: 'badge-warning', label: 'Pending' },
    approved:  { cls: 'badge-success', label: 'Approved' },
    rejected:  { cls: 'badge-danger',  label: 'Rejected' }
  };

  grid.innerHTML = filtered.map(o => {
    const s = statusMap[o.status] || { cls: 'badge-muted', label: o.status };
    const initials = o.customerName.split(' ').map(n => n[0]).slice(0,2).join('');
    const itemsHTML = o.items.map(i => `
      <div class="order-item-row">
        <span class="order-item-name">${i.name} × ${i.qty}</span>
        <span class="order-item-price">RM ${(i.price * i.qty).toFixed(2)}</span>
      </div>`).join('');

    const actionsHTML = o.status === 'pending' ? `
      <button class="btn btn-success btn-sm" onclick="approveOrder('${o.id}')"><i class="fas fa-check"></i> Approve</button>
      <button class="btn btn-ghost btn-sm" onclick="openReschedule('${o.id}')"><i class="fas fa-clock"></i></button>
      <button class="btn btn-danger btn-sm" onclick="openReject('${o.id}')"><i class="fas fa-times"></i></button>
    ` : `<span class="badge ${s.cls}" style="font-size:0.78rem;padding:5px 12px;">Order ${s.label}</span>`;

    const noteHTML = o.note ? `<div class="note-box"><i class="fas fa-info-circle"></i> ${o.note}</div>` : '';

    return `
      <div class="order-card">
        <div class="order-card-header">
          <span class="order-id">${o.id}</span>
          <span class="badge ${s.cls}">${s.label}</span>
        </div>
        <div class="order-card-body">
          <div class="order-customer">
            <div class="order-avatar">${initials}</div>
            <div>
              <div class="order-cust-name">${o.customerName}</div>
              <div class="order-cust-phone"><i class="fas fa-phone" style="font-size:0.65rem;margin-right:4px;"></i>${o.phone}</div>
            </div>
          </div>
          <div class="order-meta-row"><i class="fas fa-calendar-clock"></i> Pickup: ${formatDateTime(o.scheduledTime)}</div>
          <div class="order-meta-row"><i class="fas fa-calendar-day"></i> Ordered: ${formatDate(o.orderDate)}</div>
          <div class="order-items-list" style="margin-top:12px;">${itemsHTML}</div>
          <div class="order-total-row">
            <span class="order-total-label">Total</span>
            <span class="order-total-val">${formatRM(o.total)}</span>
          </div>
          ${noteHTML}
        </div>
        <div class="order-card-footer">${actionsHTML}</div>
      </div>`;
  }).join('');
}

// ── Approve ────────────────────────────────────
function approveOrder(id) {
  const o = orders.find(x => x.id === id);
  if (!o) return;
  // update local and fullOrders
  o.status = 'approved';
  const idx = fullOrders.findIndex(x => x.id === id);
  if (idx !== -1) fullOrders[idx] = o;
  persistOrders(`Order ${id} approved! Notification sent to ${o.customerName}.`, 'Failed to update order status.');
  renderStats();
  renderOrders();
}

// ── Reschedule ─────────────────────────────────
function openReschedule(id) {
  reschedulingId = id;
  document.getElementById('reschedule-id').textContent = id;
  document.getElementById('new-pickup-time').value = '';
  document.getElementById('reschedule-note').value = '';
  openModal('reschedule-modal');
}
function confirmReschedule() {
  const newTime = document.getElementById('new-pickup-time').value;
  const note    = document.getElementById('reschedule-note').value.trim();
  if (!newTime) { showToast('Please select a new pickup time.', 'error'); return; }
  const o = orders.find(x => x.id === reschedulingId);
  if (!o) return;
  o.scheduledTime = newTime;
  o.status = 'approved';
  if (note) o.note = 'Rescheduled: ' + note;
  const idx = fullOrders.findIndex(x => x.id === reschedulingId);
  if (idx !== -1) fullOrders[idx] = o;
  persistOrders(`Order ${reschedulingId} rescheduled and approved.`, 'Failed to reschedule order.');
  closeModal('reschedule-modal');
  renderStats();
  renderOrders();
}

// ── Reject ─────────────────────────────────────
function openReject(id) {
  rejectingId = id;
  document.getElementById('reject-id').textContent = id;
  document.getElementById('reject-note').value = '';
  openModal('reject-modal');
}
function confirmReject() {
  const note = document.getElementById('reject-note').value.trim();
  const o = orders.find(x => x.id === rejectingId);
  if (!o) return;
  o.status = 'rejected';
  o.note = note || 'Order rejected by admin.';
  const idx = fullOrders.findIndex(x => x.id === rejectingId);
  if (idx !== -1) fullOrders[idx] = o;
  persistOrders(`Order ${rejectingId} rejected. Customer notified.`, 'Failed to update order.');
  closeModal('reject-modal');
  renderStats();
  renderOrders();
}
