// M Coffee Admin - live Supabase order management

let orders = [];
let activeTab = 'all';
let reschedulingId = null;
let rejectingId = null;
let ordersRealtimeChannel = null;
let refreshTimeout = null;
let currentPage = 1;
let pageSize = 12;
let totalPages = 0;
let totalCount = 0;
const ORDER_STATUSES = ['queued', 'preparing', 'ready', 'completed', 'cancelled'];
let statusCounts = { all_orders: 0, ...Object.fromEntries([...ORDER_STATUSES,'unpaid'].map(status=>[status,0])) };
let searchRefreshTimeout = null;
let ordersLoadInProgress=false,refreshRequestedDuringLoad=false,canAdminOrderActions=false,selectedDateRange='today',waitTimerInterval=null;

function getSupabaseClient() {
  if (window.supabaseClient && typeof window.supabaseClient.rpc === 'function') {
    return window.supabaseClient;
  }
  if (window.supabase && typeof window.supabase.rpc === 'function') {
    return window.supabase;
  }
  return null;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatStatus(status) {
  return String(status || '').replace(/_/g, ' ').replace(/\b\w/g, character => character.toUpperCase());
}

function formatOrderId(order) {
  return order.order_number || `#${order.id}`;
}

function formatOrderDate(value){if(!value)return '-';const d=new Date(value);return Number.isNaN(d.getTime())?'-':d.toLocaleString('en-MY',{timeZone:'Asia/Kuching'});}
function formatKuchingTime(value){if(!value)return '-';const d=new Date(value);return Number.isNaN(d.getTime())?'-':d.toLocaleTimeString('en-MY',{timeZone:'Asia/Kuching',hour:'numeric',minute:'2-digit',hour12:true});}
function getKuchingDateString(date=new Date()){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuching',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);const v=Object.fromEntries(p.filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));return `${v.year}-${v.month}-${v.day}`;}
function shiftDate(s,n){const d=new Date(`${s}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function getSelectedDateRange(){if(selectedDateRange==='all')return{from:null,to:null};const t=getKuchingDateString();if(selectedDateRange==='yesterday'){const y=shiftDate(t,-1);return{from:y,to:y};}if(selectedDateRange==='last7')return{from:shiftDate(t,-6),to:t};return{from:t,to:t};}

function formatItemOptions(options) {
  const data = options || {};
  const parts = [];
  if (data.temperature) parts.push(data.temperature);
  if (data.milk) parts.push(data.milk);
  if (Array.isArray(data.addons) && data.addons.length) parts.push(data.addons.join(', '));
  if (data.notes) parts.push(data.notes);
  return parts.join(' • ');
}

function normalizeOrder(order) {
  return {
    ...order,
    items: Array.isArray(order.items) ? order.items : []
  };
}

async function requireActiveOrderAccess(){
 const p=await requireOperationalPageAccess('orders');
 if(!p)return false;
 const role=String(p.role||'').toLowerCase(),admin=['admin','owner'].includes(role);
 if (!admin) { window.location.replace(role === 'staff' ? 'staff-ordermanagement.html' : 'Login.html'); return false; }
 canAdminOrderActions=admin;
 document.querySelectorAll('[data-admin-only]').forEach(e=>e.hidden=!admin);
 if(!admin){activeTab='queued';}
 updateDateRangeVisibility();
 return true;
}

async function loadOrdersFromSupabase(){
 if(ordersLoadInProgress){refreshRequestedDuringLoad=true;return;}ordersLoadInProgress=true;
 try{
  const c=getSupabaseClient();if(!c)throw new Error('Supabase client is unavailable');
  const search=document.getElementById('order-search')?.value.trim()||'',range=getSelectedDateRange(),live=['queued','preparing','ready'].includes(activeTab);
  const {data,error}=await c.rpc('get_staff_orders',{p_page:currentPage,p_page_size:pageSize,p_search:search||null,p_status:activeTab==='all'?null:activeTab,p_date_from:live?null:range.from,p_date_to:live?null:range.to});
  if(error)throw error;const result=data&&!Array.isArray(data)?data:{orders:Array.isArray(data)?data:[],total_count:Array.isArray(data)?data.length:0,total_pages:Array.isArray(data)&&data.length?1:0};
  totalCount=Number(result.total_count||0);statusCounts={all_orders:0,...Object.fromEntries([...ORDER_STATUSES,'unpaid'].map(status=>[status,0])),...(result.status_counts||{})};totalPages=Number(result.total_pages||0);
  if(totalPages&&currentPage>totalPages){currentPage=totalPages;refreshRequestedDuringLoad=true;return;}
  if(!totalPages)currentPage=1;orders=(Array.isArray(result.orders)?result.orders:[]).map(normalizeOrder);renderStats();renderOrders();
 }finally{ordersLoadInProgress=false;if(refreshRequestedDuringLoad){refreshRequestedDuringLoad=false;scheduleRefresh();}}
}

function scheduleRefresh(){clearTimeout(refreshTimeout);refreshTimeout=setTimeout(()=>loadOrdersFromSupabase().catch(e=>showToast(`Unable to refresh orders: ${e.message}`,'error')),500);}

function subscribeToOrderChanges() {
  const client = getSupabaseClient();
  if (!client?.channel) return;

  if (ordersRealtimeChannel) client.removeChannel(ordersRealtimeChannel);
  ordersRealtimeChannel = client
    .channel('admin-order-management-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, scheduleRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_status_history' }, scheduleRefresh)
    .subscribe();
}

document.addEventListener('DOMContentLoaded', async () => {
  createSidebar('orders');
  setHeaderDate();

  try {
    if (!await requireActiveOrderAccess()) return;
    await loadOrdersFromSupabase();
    subscribeToOrderChanges();
    waitTimerInterval=setInterval(updateWaitTimers,30000);
  } catch (error) {
    console.error('[Admin Orders] Failed to load orders:', error);
    showToast(`Failed to load live orders: ${error.message}`, 'error');
    document.getElementById('orders-grid').innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><div class="empty-title">Unable to load orders</div><div class="empty-desc">Check the Supabase session and try again.</div></div>';
  }
});

// ── Stats Pills ────────────────────────────────
function renderStats(){
 const c=statusCounts, total=Number(c.all_orders||0);
 const cards=[
  ['all','All Orders',total,'fa-clipboard-list','green'],
  ['queued','Queued',c.queued,'fa-clock','gold'],
  ['preparing','Preparing',c.preparing,'fa-mug-hot','blue'],
  ['ready','Ready',c.ready,'fa-bell','green'],
  ['completed','Completed',c.completed,'fa-circle-check','blue'],
  ['cancelled','Cancelled',c.cancelled,'fa-circle-xmark','red'],
  ['unpaid','Unpaid',c.unpaid,'fa-wallet','gold']
 ];
 const host=document.getElementById('stats-row');
 if(host)host.innerHTML=cards.map(([key,label,value,icon,tone])=>`<button type="button" class="kpi-card ${tone} order-status-card ${activeTab===key?'active':''}" data-status="${key}" aria-pressed="${activeTab===key?'true':'false'}" onclick="setTab('${key}')"><span class="kpi-icon"><i class="fas ${icon}"></i></span><span class="kpi-value">${Number(value||0)}</span><span class="kpi-label">${label}</span></button>`).join('');
}
function updateDateRangeVisibility(){const w=document.getElementById('order-date-range-wrap');if(w)w.hidden=!canAdminOrderActions||!['all','completed','cancelled','unpaid'].includes(activeTab);}
function setDateRange(v){if(!canAdminOrderActions)return;selectedDateRange=['today','yesterday','last7','all'].includes(v)?v:'today';currentPage=1;loadOrdersFromSupabase().catch(e=>showToast(e.message,'error'));}

// ── Tab ────────────────────────────────────────
function setTab(tab){if(!canAdminOrderActions&&!['queued','preparing','ready'].includes(tab))return;activeTab=tab;currentPage=1;document.querySelectorAll('.order-status-card').forEach(b=>{const active=b.dataset.status===tab;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});updateDateRangeVisibility();loadOrdersFromSupabase().catch(e=>showToast(e.message,'error'));}

function handleOrderSearch() {
  clearTimeout(searchRefreshTimeout);
  currentPage = 1;
  searchRefreshTimeout = setTimeout(() => {
    loadOrdersFromSupabase().catch(error => showToast(`Unable to search orders: ${error.message}`, 'error'));
  }, 250);
}

function goToOrderPage(page) {
  const nextPage = Number(page);
  if (!Number.isInteger(nextPage) || nextPage < 1 || nextPage > totalPages || nextPage === currentPage) return;
  currentPage = nextPage;
  loadOrdersFromSupabase().catch(error => showToast(`Unable to load order page: ${error.message}`, 'error'));
}

function renderPagination() {
  const container = document.getElementById('orders-pagination');
  if (!container) return;
  if (totalPages <= 1) {
    container.innerHTML = totalCount ? `<span class="pagination-summary">Showing 1–${totalCount} of ${totalCount} orders</span>` : '';
    return;
  }

  const start = ((currentPage - 1) * pageSize) + 1;
  const end = Math.min(currentPage * pageSize, totalCount);
  const pageButtons = Array.from({ length: totalPages }, (_, index) => {
    const page = index + 1;
    return `<button class="pagination-btn ${page === currentPage ? 'active' : ''}" onclick="goToOrderPage(${page})" aria-label="Page ${page}" ${page === currentPage ? 'aria-current="page"' : ''}>${page}</button>`;
  }).join('');

  container.innerHTML = `
    <span class="pagination-summary">Showing ${start}–${end} of ${totalCount} orders</span>
    <div class="pagination-controls">
      <button class="pagination-btn" onclick="goToOrderPage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}>← Previous</button>
      ${pageButtons}
      <button class="pagination-btn" onclick="goToOrderPage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}>Next →</button>
    </div>
  `;
}

// ── Render Cards ───────────────────────────────
function renderOrders(){
 const g=document.getElementById('orders-grid');if(!g)return;if(!orders.length){const term=document.getElementById('order-search')?.value.trim();const label=activeTab==='all'?'orders':activeTab==='unpaid'?'unpaid orders':`${formatStatus(activeTab).toLowerCase()} orders`;const title=term?'No matching orders':`No ${label} found`;const desc=term?'Try a different customer name, order number, phone number or payment reference.':'Try changing the date range or selecting another order status.';g.innerHTML=`<div class="empty-state" style="grid-column:1/-1"><div class="empty-title">${escapeHtml(title)}</div><div class="empty-desc">${escapeHtml(desc)}</div></div>`;renderPagination();return;}
 const sm={queued:['badge-warning','Queued'],preparing:['badge-info','Preparing'],ready:['badge-success','Ready'],completed:['badge-success','Completed'],cancelled:['badge-danger','Cancelled']};
 g.innerHTML=orders.map(o=>{
  const s=sm[o.status]||['badge-muted',formatStatus(o.status)],items=o.items.map(i=>`<div class="order-item-row"><span class="order-item-name">${escapeHtml(i.name)} × ${Number(i.quantity||0)}</span><span class="order-item-price">RM ${Number(i.line_total||0).toFixed(2)}</span></div>`).join('');
  const actions=`<button class="btn btn-secondary btn-sm" onclick="openOrderDetails(${o.id})">Details</button>${o.status==='queued'&&o.payment_status==='paid'? `<button class="btn btn-success btn-sm" onclick="updateOrderStatus(${o.id},'preparing')">Prepare</button>`:''}${o.status==='preparing'&&o.payment_status==='paid'? `<button class="btn btn-success btn-sm" onclick="updateOrderStatus(${o.id},'ready')">Ready</button>`:''}${o.status==='ready'&&o.payment_status==='paid'? `<button class="btn btn-success btn-sm" onclick="updateOrderStatus(${o.id},'completed')">Complete</button>`:''}${canAdminOrderActions&&['queued','preparing','ready'].includes(o.status)?`<button class="btn btn-ghost btn-sm" onclick="openReschedule(${o.id})">Reschedule</button><button class="btn btn-danger btn-sm" onclick="openReject(${o.id})">Cancel</button>`:''}`;
  const scheduled=o.pickup_mode==='schedule'&&o.pickup_time,immediate=o.pickup_mode!=='schedule'&&['queued','preparing','ready'].includes(o.status),mins=immediate?Math.max(0,Math.floor((Date.now()-new Date(o.created_at).getTime())/60000)):0,cls=mins>=8?'wait-danger':mins>=5?'wait-warning':'wait-normal';
  const pickup=scheduled?`<div class="pickup-highlight">${o.is_rescheduled?'Rescheduled':'Scheduled'}: <b>${escapeHtml(formatKuchingTime(o.pickup_time))}</b> <small>${escapeHtml(formatOrderDate(o.pickup_time).split(',')[0])}</small></div>`:'<div class="order-meta-row">Pickup: ASAP</div>';
  return `<div class="order-card" onclick="openOrderDetails(${o.id})"><div class="order-card-header"><span class="order-id">${escapeHtml(formatOrderId(o))}</span><span class="badge ${s[0]}">${s[1]}</span></div><div class="order-card-body"><div class="order-cust-name">${escapeHtml(o.customer_name||'-')}</div><div class="order-cust-phone">${escapeHtml(o.customer_phone||'-')}</div>${pickup}${immediate?`<div class="wait-timer ${cls}" data-created-at="${escapeHtml(o.created_at)}">Waiting: <b>${mins}m</b></div>`:''}<div class="order-meta-row">Ordered: ${escapeHtml(formatOrderDate(o.created_at))}</div><div class="order-items-list">${items}</div><div class="order-total-row"><span>Total</span><b>${formatRM(o.total)}</b></div></div><div class="order-card-footer" onclick="event.stopPropagation()">${actions}</div></div>`;
 }).join('');updateWaitTimers();renderPagination();
}
function updateWaitTimers(){document.querySelectorAll('.wait-timer[data-created-at]').forEach(e=>{const n=Math.max(0,Math.floor((Date.now()-new Date(e.dataset.createdAt).getTime())/60000));e.classList.toggle('wait-warning',n>=5&&n<8);e.classList.toggle('wait-danger',n>=8);e.classList.toggle('wait-normal',n<5);e.innerHTML=`Waiting: <b>${n}m</b>`;});}

function openOrderDetails(id){
 const o=orders.find(x=>String(x.id)===String(id));if(!o)return;
 const items=o.items.map(i=>`<div class="order-item-row"><span>${escapeHtml(i.name)} × ${Number(i.quantity||0)}${formatItemOptions(i.options)?`<br><small>${escapeHtml(formatItemOptions(i.options))}</small>`:''}</span><b>RM ${Number(i.line_total||0).toFixed(2)}</b></div>`).join('');
 const bill=o.toyyibpay_bill_code||o.payment_details?.billCode||o.payment_details?.bill_code||o.payment_details?.BillCode||o.payment_details?.billcode||'-',revert=canAdminOrderActions&&['preparing','ready','completed'].includes(o.status);
 document.getElementById('order-details-body').innerHTML=`<div class="order-meta-row">Order: ${escapeHtml(formatOrderId(o))} (ID ${escapeHtml(o.id)})</div><div class="order-meta-row">Customer: ${escapeHtml(o.customer_name||'-')}</div><div class="order-meta-row">Email: ${escapeHtml(o.customer_email||'-')}</div><div class="order-meta-row">Phone: ${escapeHtml(o.customer_phone||'-')}</div><div class="order-meta-row">Status: ${escapeHtml(formatStatus(o.status))}</div><div class="order-meta-row">Pickup: ${o.pickup_mode==='schedule'?'Scheduled':'ASAP'} ${o.pickup_time?escapeHtml(formatOrderDate(o.pickup_time)):''}</div><div class="order-meta-row">Payment: ${escapeHtml(o.payment_method||'-')} · ${escapeHtml(formatStatus(o.payment_status||'pending'))}</div><div class="order-meta-row">ToyyibPay Bill Code: <b>${escapeHtml(bill)}</b></div><div class="order-meta-row">Payment Reference: ${escapeHtml(o.payment_reference||'-')}</div><div class="order-meta-row">Paid At: ${escapeHtml(o.paid_at?formatOrderDate(o.paid_at):'Not recorded')}</div><div class="order-meta-row">Ordered: ${escapeHtml(formatOrderDate(o.created_at))}</div><div class="order-items-list">${items}</div><div class="order-total-row"><span>Total</span><b>${formatRM(o.total)}</b></div>${revert?`<div style="text-align:right;margin-top:14px"><button class="btn btn-secondary" onclick="revertOrderStatus(${o.id})">Revert Status</button></div>`:''}`;
 openModal('order-details-modal');
}

async function updateOrderStatus(id,status,note=null){
 const c=getSupabaseClient(),o=orders.find(x=>String(x.id)===String(id));if(!c||!o)return;
 if(status==='cancelled'&&!canAdminOrderActions)return;
 if(status==='cancelled'&&!String(note||'').trim()){showToast('Cancellation reason is required.','error');return;}
 try{const {error}=await c.rpc('set_order_status',{p_order_id:Number(id),p_status:status,p_note:note||`Order moved to ${status}`,p_expected_current_status:o.status});if(error)throw error;showToast('Order status updated.','success');await loadOrdersFromSupabase();if(document.getElementById('order-details-modal')?.classList.contains('active'))closeModal('order-details-modal');}
 catch(e){showToast(e.code==='40001'?'Another staff member changed this order. Refreshing latest status.':e.message,'error');scheduleRefresh();}
}
async function revertOrderStatus(id){
 if(!canAdminOrderActions)return;const o=orders.find(x=>String(x.id)===String(id));if(!o||!confirm(`Revert ${formatOrderId(o)} from ${formatStatus(o.status)}?`))return;
 try{const {error}=await getSupabaseClient().rpc('admin_revert_order_status',{p_order_id:Number(id),p_expected_current_status:o.status,p_note:'Reverted by Owner/Admin'});if(error)throw error;await loadOrdersFromSupabase();openOrderDetails(id);showToast('Order status reverted.','success');}
 catch(e){showToast(e.message,'error');scheduleRefresh();}
}

// ── Reschedule ─────────────────────────────────
function openReschedule(id) { if(!canAdminOrderActions)return;
  reschedulingId = id;
  document.getElementById('reschedule-id').textContent = id;
  document.getElementById('new-pickup-time').value = '';
  document.getElementById('reschedule-note').value = '';
  openModal('reschedule-modal');
}
async function confirmReschedule() { if(!canAdminOrderActions)return;
  const newTime = document.getElementById('new-pickup-time').value;
  const note = document.getElementById('reschedule-note').value.trim();
  if (!newTime) { showToast('Please select a new pickup time.', 'error'); return; }
  const pickupTime = new Date(`${newTime}:00+08:00`);
  if (Number.isNaN(pickupTime.getTime()) || pickupTime <= new Date()) { showToast('Choose a future pickup time.', 'error'); return; }
  try {
    await getSupabaseClient().rpc('admin_reschedule_order', {
      p_order_id: Number(reschedulingId),
      p_pickup_time: pickupTime.toISOString(),
      p_note: note || 'Pickup rescheduled by admin.'
    }).then(({error})=>{if(error)throw error;});
    closeModal('reschedule-modal');
    showToast(`Order ${reschedulingId} rescheduled.`, 'success');
    await loadOrdersFromSupabase();
  } catch(error) { showToast(`Failed to reschedule order: ${error.message}`, 'error'); }
}

// ── Reject ─────────────────────────────────────
function openReject(id) { if(!canAdminOrderActions)return;
  rejectingId = id;
  document.getElementById('reject-id').textContent = id;
  document.getElementById('reject-note').value = '';
  openModal('reject-modal');
}
function confirmReject(){if(!canAdminOrderActions)return;const note=document.getElementById('reject-note').value.trim();if(!note){showToast('Please enter a cancellation reason.','error');document.getElementById('reject-note').focus();return;}closeModal('reject-modal');updateOrderStatus(rejectingId,'cancelled',note);}

