/* =========================================================
   BULK ORDER PAGE - DEMO VERSION
   Stores requests in localStorage for progress demo.
========================================================= */

let bulkCart = [];

// ---------------------------------------------------------
// TEMPORARY LIMIT FOR DEMO
// Change this number once the client confirms the actual max.
// ---------------------------------------------------------
const MAX_BULK_QTY = 50; 

/* =========================================================
   LOAD CART
========================================================= */

function loadBulkCart() {

  const raw = JSON.parse(localStorage.getItem('cart')) || [];

  bulkCart = Array.isArray(raw)
    ? raw.filter(i => i && typeof i === 'object')
    : [];
}

/* =========================================================
   SAVE CART
========================================================= */

function saveBulkCart() {

  localStorage.setItem('cart', JSON.stringify(bulkCart));

  updateBulkNavCart();
}

/* =========================================================
   NAV CART BADGE
========================================================= */

function updateBulkNavCart() {

  const badge = document.getElementById('bottom-nav-cart-count');
  const total = document.getElementById('bottom-nav-cart-total');

  if (!badge || !total) return;

  let items = 0;
  let price = 0;

  bulkCart.forEach(item => {

    const qty = Number(item.quantity) || 0;
    const unit = Number(item.price) || 0;

    items += qty;
    price += qty * unit;
  });

  badge.textContent = items;
  total.textContent = `RM ${price.toFixed(2)}`;
}

/* =========================================================
   RENDER ITEMS
========================================================= */

function renderBulkItems() {

  const container = document.getElementById('bulk-items');
  const emptyBox  = document.getElementById('bulk-empty');
  const totalEl   = document.getElementById('bulk-total-amount');

  if (!container || !emptyBox || !totalEl) return;

  container.innerHTML = '';

  if (bulkCart.length === 0) {

    emptyBox.style.display = 'block';
    totalEl.textContent = 'RM 0.00';
    return;
  }

  emptyBox.style.display = 'none';

  let grandTotal = 0;

  bulkCart.forEach((item, index) => {

    const qty = Number(item.quantity) || 1;
    const unit = Number(item.price) || 0;
    const line = unit * qty;

    grandTotal += line;

    const metaParts = [];

    if (item.temperature) metaParts.push(item.temperature);
    if (item.milk) metaParts.push(item.milk);
    if (item.addons?.length) metaParts.push(item.addons.join(', '));

    const card = document.createElement('div');

    card.className = 'bulk-item';

    card.innerHTML = `
      <img
        src="${item.image || ''}"
        alt="${item.name || 'Item'}"
        class="bulk-item-img"
        onerror="this.style.display='none'"
      >

      <div class="bulk-item-info">
        <div class="bulk-item-name">${item.name || 'Item'}</div>
        <div class="bulk-item-meta">
          ${metaParts.join(' • ') || 'No customization'}
        </div>
      </div>

      <div class="bulk-item-qty">
        <button
          type="button"
          class="bulk-qty-btn"
          data-action="minus"
          data-index="${index}"
        >−</button>

        <span class="bulk-qty-value">${qty}</span>

        <button
          type="button"
          class="bulk-qty-btn"
          data-action="plus"
          data-index="${index}"
        >+</button>
      </div>
    `;

    container.appendChild(card);
  });

  totalEl.textContent = `RM ${grandTotal.toFixed(2)}`;

  container.querySelectorAll('.bulk-qty-btn').forEach(btn => {

    btn.addEventListener('click', () => {

      const idx = Number(btn.dataset.index);
      const action = btn.dataset.action;

      if (Number.isNaN(idx) || !bulkCart[idx]) return;

      /* PLUS */
      if (action === 'plus') {
        
        const currentQty = Number(bulkCart[idx].quantity) || 1;

        // 👇 CHECK LIMIT
        if (currentQty >= MAX_BULK_QTY) {
          showBulkError(`Maximum quantity per item is ${MAX_BULK_QTY}. Please contact us for larger orders.`);
          return;
        }

        bulkCart[idx].quantity = currentQty + 1;

      /* MINUS */
      } else if (action === 'minus') {

        const current = Number(bulkCart[idx].quantity) || 1;

        if (current <= 1) {

          bulkCart.splice(idx, 1);

        } else {

          bulkCart[idx].quantity = current - 1;
        }
      }
      
      // Hide any previous error when user clicks
      hideBulkError(); 

      saveBulkCart();
      renderBulkItems();
    });
  });
}

/* =========================================================
   VALIDATION
========================================================= */

function validateBulkForm(payload) {

  if (!payload.customer_name) {
    return 'Please enter your full name.';
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!emailRegex.test(payload.customer_email)) {
    return 'Please enter a valid email address.';
  }

  const phoneRegex = /^[0-9]{9,12}$/;

  if (!phoneRegex.test(payload.customer_phone)) {
    return 'Please enter a valid phone number (9–12 digits).';
  }

  if (!payload.pickup_date) {
    return 'Please choose a pickup date.';
  }

  if (!payload.pickup_time) {
    return 'Please choose a pickup time.';
  }

  if (bulkCart.length === 0) {
    return 'Please add at least one item to your bulk order.';
  }

  /* CHECK LIMIT BEFORE SUBMIT */
  for (const item of bulkCart) {
    if (item.quantity > MAX_BULK_QTY) {
      return `Maximum quantity for ${item.name} is ${MAX_BULK_QTY}. Please adjust your cart.`;
    }
  }

  return null;
}

/* =========================================================
   BUILD ITEMS PAYLOAD
========================================================= */

function buildItemsPayload() {

  return bulkCart.map(item => ({

    id: item.id || null,

    name: item.name || 'Item',

    price: Number(item.price) || 0,

    quantity: Number(item.quantity) || 1,

    options: {
      temperature: item.temperature || null,
      milk: item.milk || null,
      addons: Array.isArray(item.addons) ? item.addons : [],
      notes: item.notes || ''
    }
  }));
}

/* =========================================================
   SHOW / HIDE ERROR
========================================================= */

function showBulkError(message) {

  const el = document.getElementById('bulk-error');

  if (!el) return;

  el.textContent = message;
  el.style.display = 'block';

  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function hideBulkError() {

  const el = document.getElementById('bulk-error');

  if (!el) return;

  el.style.display = 'none';
}

/* =========================================================
   GENERATE DEMO REFERENCE NUMBER
========================================================= */

function generateBulkRefNumber() {

  const now = new Date();

  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');

  const random = String(
    Math.floor(Math.random() * 9000) + 1000
  );

  return `B-${yy}${mm}${dd}-${random}`;
}

/* =========================================================
   SUBMIT (DEMO)
========================================================= */

function submitBulkOrder(event) {

  event.preventDefault();

  hideBulkError();

  const btn = document.getElementById('bulk-submit-btn');

  const payload = {

    customer_name:  document.getElementById('bulk-name')?.value.trim() || '',
    customer_email: document.getElementById('bulk-email')?.value.trim() || '',
    customer_phone: document.getElementById('bulk-phone')?.value.trim() || '',

    pickup_date: document.getElementById('bulk-date')?.value || '',
    pickup_time: document.getElementById('bulk-time')?.value || ''
  };

  const validationError = validateBulkForm(payload);

  if (validationError) {
    showBulkError(validationError);
    return;
  }

  const items = buildItemsPayload();

  const estimatedTotal = items.reduce((sum, item) => {
    return sum + (item.price * item.quantity);
  }, 0);

  const requestNumber = generateBulkRefNumber();

  /* BUILD REQUEST OBJECT (DEMO) */

  const request = {

    request_number: requestNumber,

    customer_name:  payload.customer_name,
    customer_email: payload.customer_email.toLowerCase(),
    customer_phone: payload.customer_phone,

    pickup_date: payload.pickup_date,
    pickup_time: payload.pickup_time,

    items,
    estimated_total: Number(estimatedTotal.toFixed(2)),

    status: 'pending_approval',

    created_at: new Date().toISOString()
  };

  /* STORE IN LOCALSTORAGE (DEMO) */

  const existing =
    JSON.parse(localStorage.getItem('bulk_order_requests')) || [];

  existing.unshift(request);

  localStorage.setItem(
    'bulk_order_requests',
    JSON.stringify(existing)
  );

  /* REMEMBER LAST REFERENCE FOR STATUS PAGE */

  localStorage.setItem(
    'last_bulk_request_ref',
    requestNumber
  );

  /* DISABLE BUTTON WHILE SHOWING MODAL */

  if (btn) {

    btn.disabled = true;
    btn.textContent = 'Submitting...';
  }

  /* SHOW SUCCESS MODAL AFTER SHORT DELAY */

  setTimeout(() => {

    /* CLEAR CART */

    localStorage.removeItem('cart');
    bulkCart = [];
    updateBulkNavCart();

    /* SET REFERENCE IN MODAL */

    const refEl = document.getElementById('bulk-ref-number');

    if (refEl) {
      refEl.textContent = requestNumber;
    }

    /* SET TRACK BUTTON LINK */

    const trackBtn = document.getElementById('bulk-track-btn');

    if (trackBtn) {
      trackBtn.href = `bulk-status.html?ref=${encodeURIComponent(requestNumber)}`;
    }

    /* OPEN MODAL */

    const modal = document.getElementById('bulk-success-modal');

    if (modal) {
      modal.classList.add('open');
    }

    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Submit Booking Request';
    }

  }, 600);
}

/* =========================================================
   MIN DATE (today)
========================================================= */

function setMinPickupDate() {

  const dateEl = document.getElementById('bulk-date');

  if (!dateEl) return;

  const today = new Date();

  const year  = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day   = String(today.getDate()).padStart(2, '0');

  dateEl.min = `${year}-${month}-${day}`;
}

/* =========================================================
   INIT
========================================================= */

document.addEventListener('DOMContentLoaded', () => {

  loadBulkCart();

  renderBulkItems();

  updateBulkNavCart();

  setMinPickupDate();

  const form = document.getElementById('bulk-order-form');

  if (form) {
    form.addEventListener('submit', submitBulkOrder);
  }
});