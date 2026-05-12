// ========== GLOBAL VARIABLES ==========
let orders = [];
let scheduledOrders = [];
let currentOrderId = null;
let currentQueueTime = 0;

// ========== DOM ELEMENTS ==========
const modal = document.getElementById('orderModal');
const modalBody = document.getElementById('modalBody');
const modalClose = document.getElementById('modalClose');
const modalReadyBtn = document.getElementById('modalReadyBtn');
const modalTimeUp = document.getElementById('modalTimeUp');
const modalTimeDown = document.getElementById('modalTimeDown');
const modalQueueTimeSpan = document.getElementById('modalQueueTime');

// ========== CLOCK FUNCTION ==========
function updateClock() {
    const now = new Date();
    const clockElement = document.getElementById('clock');
    if (clockElement) {
        clockElement.innerText = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
}
setInterval(updateClock, 1000);
updateClock();

// ========== TOAST NOTIFICATION ==========
function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast-notification';
    toast.innerHTML = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// ========== LOAD DATA FROM LOCALSTORAGE ==========
function loadData() {
    let storedScheduled = JSON.parse(localStorage.getItem('scheduledOrders'));
    if (!storedScheduled || storedScheduled.length === 0) {
        scheduledOrders = [
            { id: "#3001", items: [{ name: "Pumpkin Spice Latte", qty: 3, modifier: "whipped cream" }, { name: "Christmas Blend", qty: 2, modifier: "extra hot" }], scheduledTime: "2025-05-10T15:00:00", status: "pending_approval" },
            { id: "#3002", items: [{ name: "Peppermint Mocha", qty: 2, modifier: "no sugar" }], scheduledTime: "2025-05-11T14:30:00", status: "pending_approval" },
            { id: "#2001", items: [{ name: "Caramel Brulee Latte", qty: 2, modifier: "extra shot" }], scheduledTime: "2025-05-08T12:00:00", status: "approved" },
            { id: "#2002", items: [{ name: "Irish Cream Coffee", qty: 1, modifier: "whipped cream" }], scheduledTime: "2025-05-08T13:00:00", status: "approved" }
        ];
        localStorage.setItem('scheduledOrders', JSON.stringify(scheduledOrders));
    } else {
        scheduledOrders = storedScheduled;
    }
    
    let storedOrders = JSON.parse(localStorage.getItem('coffeeOrders'));
    if (!storedOrders || storedOrders.length === 0) {
        orders = [
            { id: "#1001", time: "15 mins ago", queueTime: 15, items: [{ name: "Latte", qty: 2, modifier: "extra shot" }, { name: "Croissant", qty: 1, modifier: "" }], status: "preparing", isScheduled: false },
            { id: "#1002", time: "8 mins ago", queueTime: 8, items: [{ name: "Americano", qty: 1, modifier: "less sugar" }, { name: "Caramel Macchiato", qty: 1, modifier: "extra hot" }], status: "pending", isScheduled: false },
            { id: "#1003", time: "20 mins ago", queueTime: 20, items: [{ name: "Espresso", qty: 2, modifier: "double shot" }], status: "accept", isScheduled: false },
            { id: "#1004", time: "3 mins ago", queueTime: 3, items: [{ name: "Matcha Latte", qty: 1, modifier: "oat milk" }, { name: "Blueberry Muffin", qty: 1, modifier: "" }], status: "preparing", isScheduled: false }
        ];
        localStorage.setItem('coffeeOrders', JSON.stringify(orders));
    } else {
        orders = storedOrders;
    }
    renderAll();
}

function saveAll() {
    localStorage.setItem('scheduledOrders', JSON.stringify(scheduledOrders));
    localStorage.setItem('coffeeOrders', JSON.stringify(orders));
}

// ========== ACCEPT APPROVED SCHEDULED ORDER ==========
function acceptScheduledOrder(orderId) {
    const orderIndex = scheduledOrders.findIndex(o => o.id === orderId);
    if (orderIndex !== -1 && scheduledOrders[orderIndex].status === 'approved') {
        const order = scheduledOrders[orderIndex];
        const newOrder = {
            id: order.id,
            time: "just now",
            queueTime: 0,
            items: order.items,
            status: "accept",
            isScheduled: true,
            scheduledTime: order.scheduledTime
        };
        orders.push(newOrder);
        scheduledOrders.splice(orderIndex, 1);
        saveAll();
        renderAll();
        showToast(` Order ${orderId} has been accepted and moved to active orders.`);
    }
}

// ========== UPDATE ORDER STATUS ==========
function updateOrderStatus(orderId, newStatus, message) {
    const order = orders.find(o => o.id === orderId);
    if (order && order.status !== newStatus) {
        order.status = newStatus;
        saveAll();
        renderAll();
        showToast(message);
    }
}

function updateQueueTime(orderId, newTime) {
    const order = orders.find(o => o.id === orderId);
    if (order && order.status !== 'completed') {
        order.queueTime = newTime;
        if (newTime === 0) order.time = "just now";
        else if (newTime === 1) order.time = "1 min ago";
        else order.time = `${newTime} mins ago`;
        saveAll();
        renderAll();
    }
}

// ========== MODAL FUNCTIONS ==========
function openOrderModal(orderId) {
    const order = orders.find(o => o.id === orderId);
    if (!order) return;
    
    currentOrderId = orderId;
    currentQueueTime = order.queueTime || 0;
    modalQueueTimeSpan.innerText = currentQueueTime;
    
    let itemsHtml = '';
    order.items.forEach(item => {
        itemsHtml += `
            <div class="order-detail-item">
                <div>
                    <div class="order-detail-name">${item.name}</div>
                    ${item.modifier ? `<div class="order-detail-modifier"> ${item.modifier}</div>` : ''}
                </div>
                <div class="order-detail-qty">x${item.qty}</div>
            </div>
        `;
    });
    
    modalBody.innerHTML = `
        <div class="order-detail-section">
            <div class="order-detail-id">Order ID: ${order.id}</div>
            ${order.isScheduled ? `<div class="order-type-badge scheduled"> Scheduled Order</div>` : '<div class="order-type-badge regular"> Regular Order</div>'}
            ${order.scheduledTime ? `<div class="order-scheduled-time"> Scheduled for: ${new Date(order.scheduledTime).toLocaleString()}</div>` : ''}
        </div>
        ${itemsHtml}
    `;
    
    modal.classList.add('active');
}

function closeModal() {
    modal.classList.remove('active');
    currentOrderId = null;
}

function increaseTime() {
    if (currentOrderId) {
        currentQueueTime++;
        modalQueueTimeSpan.innerText = currentQueueTime;
        updateQueueTime(currentOrderId, currentQueueTime);
        showToast(` Wait time increased to ${currentQueueTime} min${currentQueueTime !== 1 ? 's' : ''}`);
    }
}

function decreaseTime() {
    if (currentOrderId && currentQueueTime > 0) {
        currentQueueTime--;
        modalQueueTimeSpan.innerText = currentQueueTime;
        updateQueueTime(currentOrderId, currentQueueTime);
        showToast(` Wait time decreased to ${currentQueueTime} min${currentQueueTime !== 1 ? 's' : ''}`);
    } else if (currentQueueTime === 0) {
        showToast(" Wait time cannot be negative");
    }
}

function markOrderAsReadyFromModal() {
    if (!currentOrderId) return;
    const order = orders.find(o => o.id === currentOrderId);
    if (order && order.status !== 'ready' && order.status !== 'completed') {
        updateOrderStatus(currentOrderId, 'ready', ` Order ${currentOrderId} is READY for pickup!`);
        closeModal();
    } else if (order && order.status === 'ready') {
        showToast(` Order ${currentOrderId} is already marked as READY.`);
        closeModal();
    } else if (order && order.status === 'completed') {
        showToast(` Order ${currentOrderId} is already COMPLETED.`);
        closeModal();
    }
}

// ========== RENDER SCHEDULED ORDERS TABLE ==========
function renderScheduledTable() {
    const tbody = document.getElementById('scheduledTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    
    if (scheduledOrders.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; padding: 48px; color: #7A8A7A;"> No scheduled orders.     </td></tr>';
        return;
    }
    
    scheduledOrders.forEach(order => {
        const itemsText = order.items.map(i => `${i.name} x${i.qty} ${i.modifier ? `(${i.modifier})` : ''}`).join(', ');
        const scheduledTimeDisplay = new Date(order.scheduledTime).toLocaleString();
        
        let statusStyle = '', statusText = '', actionButton = '';
        
        if (order.status === 'pending_approval') {
            statusStyle = 'background: #E8A735; color: white;';
            statusText = 'Pending Approval';
            actionButton = '<span style="color: #8A9A8A; font-size: 12px;">-</span>';
        } else if (order.status === 'approved') {
            statusStyle = 'background: #5E8C61; color: white;';
            statusText = 'Approved';
            actionButton = `<button class="accept-scheduled-btn" data-id="${order.id}"> Accept</button>`;
        }
        
        const row = document.createElement('tr');
        row.innerHTML = `
            <td style="font-weight: 600;">${order.id} <span class="scheduled-badge"> Scheduled</span></td>
            <td>${itemsText}</td>
            <td> ${scheduledTimeDisplay}</td>
            <td><span class="status-badge-small" style="${statusStyle}">${statusText}</span></td>
            <td>${actionButton}</td>
        `;
        tbody.appendChild(row);
    });
    
    document.querySelectorAll('.accept-scheduled-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            acceptScheduledOrder(btn.dataset.id);
        });
    });
}

// ========== RENDER ORDER CARDS ==========
function renderOrders() {
    const container = document.getElementById('ordersGrid');
    if (!container) return;
    container.innerHTML = '';
    
    const sortedOrders = [...orders].sort((a, b) => (b.queueTime || 0) - (a.queueTime || 0));
    
    sortedOrders.forEach(order => {
        const card = document.createElement('div');
        card.className = `order-card ${order.status === 'ready' ? 'ready-glow' : ''}`;
        
        let itemsHtml = '';
        order.items.forEach(item => {
            itemsHtml += `<div class="item">${item.name} x${item.qty}<span class="item-modifier">- ${item.modifier || 'no modifiers'}</span></div>`;
        });
        
        let statusBadge = '';
        if (order.status === 'preparing') {
            statusBadge = '<div class="status-badge status-preparing"> In Progress</div>';
        } else if (order.status === 'ready') {
            statusBadge = '<div class="status-badge status-ready"> Ready for Pickup</div>';
        }
        
        let timeDisplay = order.time;
        if (order.queueTime === 0 && !order.isScheduled) timeDisplay = "just now";
        else if (order.queueTime === 1) timeDisplay = "1 min ago";
        else if (order.queueTime > 1) timeDisplay = `${order.queueTime} mins ago`;
        
        const scheduledBadge = order.isScheduled ? '<span class="card-scheduled-badge"> Scheduled</span>' : '';
        const isCompleted = order.status === 'completed';
        
        card.innerHTML = `
            <div class="order-header">
                <span class="order-id">${order.id} ${scheduledBadge}</span>
                <span class="order-time"> ${timeDisplay}</span>
            </div>
            <div class="order-items">${itemsHtml}</div>
            ${statusBadge}
            <div class="order-actions">
                <button class="status-btn accept" data-id="${order.id}" data-status="accept">Accept</button>
                <button class="status-btn pending" data-id="${order.id}" data-status="pending">Pending</button>
                <button class="status-btn preparing" data-id="${order.id}" data-status="preparing">Preparing</button>
                <button class="status-btn ready" data-id="${order.id}" data-status="ready" ${isCompleted ? 'disabled style="opacity:0.5; cursor:not-allowed;"' : ''}>Ready</button>
                <button class="status-btn completed" data-id="${order.id}" data-status="completed">Completed</button>
            </div>
        `;
        
        const btns = card.querySelectorAll('.status-btn');
        btns.forEach(btn => {
            if (btn.dataset.status === order.status) btn.classList.add('active');
            
            btn.addEventListener('click', function() {
                const orderId = this.dataset.id;
                const newStatus = this.dataset.status;
                const order = orders.find(o => o.id === orderId);
                
                if (order && order.status !== newStatus) {
                    if (newStatus === 'preparing') {
                        openOrderModal(orderId);
                    } else {
                        const messages = {
                            'accept': ` Order ${orderId} has been ACCEPTED.`,
                            'pending': ` Order ${orderId} is now PENDING.`,
                            'ready': ` Order ${orderId} is READY for pickup!`,
                            'completed': ` Order ${orderId} is COMPLETED.`
                        };
                        updateOrderStatus(orderId, newStatus, messages[newStatus]);
                    }
                }
            });
        });
        container.appendChild(card);
    });
}

function renderAll() {
    renderScheduledTable();
    renderOrders();
}

// ========== EVENT LISTENERS ==========
function init() {
    loadData();
    
    if (modalClose) modalClose.addEventListener('click', closeModal);
    if (modalReadyBtn) modalReadyBtn.addEventListener('click', markOrderAsReadyFromModal);
    if (modalTimeUp) modalTimeUp.addEventListener('click', increaseTime);
    if (modalTimeDown) modalTimeDown.addEventListener('click', decreaseTime);
    if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
}

init();