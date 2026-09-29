/* =========================================================
   CART & CHECKOUT
   Cart → Place Order → Contact Modal → Tracking
========================================================= */

let cart = JSON.parse(localStorage.getItem('cart')) || [];

cart = Array.isArray(cart)
  ? cart.filter(i => i && typeof i === 'object')
  : [];

localStorage.setItem('cart', JSON.stringify(cart));

/* =========================================================
   STATE
========================================================= */

let pickupMode = 'asap';
let pickupDate = '';
let pickupTime = '';

/* =========================================================
   NAV CART BADGE
========================================================= */

function updateNavCart() {

  const badge = document.getElementById('bottom-nav-cart-count');
  const total = document.getElementById('bottom-nav-cart-total');

  if (!badge || !total) return;

  let items = 0;
  let price = 0;

  cart.forEach(item => {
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

function renderCart() {

  const container = document.getElementById('cart-items');
  const emptyBox  = document.getElementById('cart-empty');
  const subtotalEl = document.getElementById('ck-subtotal');
  const totalEl    = document.getElementById('ck-total');
  const placeBtn   = document.getElementById('ck-place-btn');

  if (!container || !emptyBox) return;

  container.innerHTML = '';

  if (cart.length === 0) {

    emptyBox.style.display = 'block';

    if (subtotalEl) subtotalEl.textContent = 'RM 0.00';
    if (totalEl) totalEl.textContent = 'RM 0.00';
    if (placeBtn) placeBtn.disabled = true;

    return;
  }

  emptyBox.style.display = 'none';
  if (placeBtn) placeBtn.disabled = false;

  let subtotal = 0;

  cart.forEach(item => {

    const qty = Number(item.quantity) || 1;
    const unit = Number(item.price) || 0;
    const line = qty * unit;

    subtotal += line;

    const metaParts = [];
    if (item.temperature) metaParts.push(item.temperature);
    if (item.milk) metaParts.push(item.milk);
    if (item.addons?.length) metaParts.push(item.addons.join(', '));

    const card = document.createElement('div');
    card.className = 'ck-item';

    card.innerHTML = `
      <img
        src="${item.image || ''}"
        alt="${item.name || 'Item'}"
        class="ck-item-img"
        onerror="this.style.display='none'"
      >
      <div class="ck-item-info">
        <div class="ck-item-name">${item.name || 'Item'}</div>
        <div class="ck-item-meta">
          ${metaParts.join(' • ') || 'No customization'}
        </div>
      </div>
      <div class="ck-item-qty">×${qty}</div>
      <div class="ck-item-price">RM ${line.toFixed(2)}</div>
    `;

    container.appendChild(card);
  });

  if (subtotalEl) subtotalEl.textContent = `RM ${subtotal.toFixed(2)}`;
  if (totalEl)    totalEl.textContent    = `RM ${subtotal.toFixed(2)}`;
}

/* =========================================================
   PICKUP OPTIONS
========================================================= */

function setPickupMode(mode) {

  pickupMode = mode;

  const readyBtn = document.getElementById('ck-pickup-ready');
  const scheduleBtn = document.getElementById('ck-pickup-schedule');
  const scheduleBox = document.getElementById('ck-schedule');

  if (!readyBtn || !scheduleBtn || !scheduleBox) return;

  readyBtn.classList.toggle('active', mode === 'asap');
  scheduleBtn.classList.toggle('active', mode === 'schedule');

  scheduleBox.style.display = mode === 'schedule' ? 'grid' : 'none';

  if (mode === 'asap') {
    pickupDate = '';
    pickupTime = '';
  }
}

function setMinPickupDate() {

  const dateEl = document.getElementById('ck-pickup-date');

  if (!dateEl) return;

  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');

  dateEl.min = `${year}-${month}-${day}`;
}

/* =========================================================
   ERROR HELPERS
========================================================= */

function showCartError(message) {

  const el = document.getElementById('ck-cart-error');

  if (!el) return;

  el.textContent = message;
  el.style.display = 'block';

  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function hideCartError() {

  const el = document.getElementById('ck-cart-error');
  if (el) el.style.display = 'none';
}

/* =========================================================
   CONTACT MODAL
========================================================= */

function openContactModal() {

  const modal = document.getElementById('ck-contact-modal');
  if (!modal) return;

  modal.classList.add('open');

  const nameEl = document.getElementById('ck-name');
  const emailEl = document.getElementById('ck-email');
  const phoneEl = document.getElementById('ck-phone');

  if (nameEl) nameEl.value = sessionStorage.getItem('checkout_name') || '';
  if (emailEl) emailEl.value = sessionStorage.getItem('checkout_email') || '';
  if (phoneEl) phoneEl.value = sessionStorage.getItem('checkout_phone') || '';

  clearFieldErrors();
}

function closeContactModal() {

  const modal = document.getElementById('ck-contact-modal');
  if (modal) modal.classList.remove('open');
}

function clearFieldErrors() {

  ['ck-name', 'ck-email', 'ck-phone'].forEach(id => {

    const input = document.getElementById(id);
    const errId = `${id}-error`;
    const err = document.getElementById(errId);

    if (input) input.classList.remove('invalid');
    if (err) err.textContent = '';
  });
}

function showFieldError(fieldId, message) {

  const input = document.getElementById(fieldId);
  const err = document.getElementById(`${fieldId}-error`);

  if (input) input.classList.add('invalid');
  if (err) err.textContent = message;
}

function validateContact() {

  clearFieldErrors();

  let valid = true;

  const name  = document.getElementById('ck-name')?.value.trim() || '';
  const email = document.getElementById('ck-email')?.value.trim() || '';
  const phone = document.getElementById('ck-phone')?.value.trim() || '';

  if (!name) {
    showFieldError('ck-name', 'Please enter your full name.');
    valid = false;
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!email || !emailRegex.test(email)) {
    showFieldError('ck-email', 'Please enter a valid email address.');
    valid = false;
  }

  const phoneRegex = /^[0-9]{9,12}$/;

  if (!phone || !phoneRegex.test(phone)) {
    showFieldError('ck-phone', 'Please enter a valid phone number (9–12 digits).');
    valid = false;
  }

  if (!valid) return null;

  return { name, email, phone };
}

/* =========================================================
   PLACE ORDER — validates cart + pickup + bank
========================================================= */

function handlePlaceOrder() {

  hideCartError();

  /* 1. Cart must not be empty */

  if (cart.length === 0) {
    showCartError('Your cart is empty. Add items before placing an order.');
    return;
  }

  /* 2. Pickup validation */

  if (pickupMode === 'schedule') {

    const dateEl = document.getElementById('ck-pickup-date');
    const timeEl = document.getElementById('ck-pickup-time');

    const date = dateEl?.value || '';
    const time = timeEl?.value || '';

    if (!date) {
      showCartError('Please choose a pickup date.');
      return;
    }

    if (!time) {
      showCartError('Please choose a pickup time.');
      return;
    }

    pickupDate = date;
    pickupTime = time;
  } else {
    pickupDate = '';
    pickupTime = '';
  }

  /* 3. Bank must be selected */

  const bankEl = document.getElementById('ck-bank-select');
  const bankErr = document.getElementById('ck-bank-error');

  const bank = bankEl?.value || '';

  if (!bank) {

    if (bankEl) bankEl.classList.add('invalid');
    if (bankErr) bankErr.textContent = 'Please select your bank.';

    showCartError('Please select your bank before placing the order.');
    return;
  }

  if (bankEl) bankEl.classList.remove('invalid');
  if (bankErr) bankErr.textContent = '';

  /* 4. Save pickup + bank to sessionStorage */

  sessionStorage.setItem('checkout_pickup_mode', pickupMode);
  sessionStorage.setItem('checkout_pickup_date', pickupDate);
  sessionStorage.setItem('checkout_pickup_time', pickupTime);
  sessionStorage.setItem('checkout_bank', bank);

  /* 5. Open contact modal */

  openContactModal();
}

/* =========================================================
   CONTINUE — save contact + redirect to tracking
========================================================= */

function handleContactContinue() {

  const contact = validateContact();

  if (!contact) return;

  /* Save contact */

  sessionStorage.setItem('checkout_name', contact.name);
  sessionStorage.setItem('checkout_email', contact.email.toLowerCase());
  sessionStorage.setItem('checkout_phone', contact.phone);

  /* Generate demo order number */

  const orderNumber =
    `#MC-${String(Math.floor(Math.random() * 9000) + 1000)}`;

  sessionStorage.setItem('last_order_number', orderNumber);

  /* Generate demo queue number */

  const queueNumber = String(
    Math.floor(Math.random() * 90) + 10
  );

  sessionStorage.setItem('last_queue_number', queueNumber);

  /* Redirect to tracking page */

  window.location.href = 'tracking.html';
}

/* =========================================================
   INIT
========================================================= */

document.addEventListener('DOMContentLoaded', () => {

  renderCart();
  updateNavCart();
  setMinPickupDate();

  /* Pickup buttons */

  const readyBtn    = document.getElementById('ck-pickup-ready');
  const scheduleBtn = document.getElementById('ck-pickup-schedule');

  if (readyBtn) {
    readyBtn.addEventListener('click', () => setPickupMode('asap'));
  }

  if (scheduleBtn) {
    scheduleBtn.addEventListener('click', () => setPickupMode('schedule'));
  }

  /* Schedule pickers */

  const dateEl = document.getElementById('ck-pickup-date');
  const timeEl = document.getElementById('ck-pickup-time');

  if (dateEl) {
    dateEl.addEventListener('change', () => {
      pickupDate = dateEl.value;
    });
  }

  if (timeEl) {
    timeEl.addEventListener('change', () => {
      pickupTime = timeEl.value;
    });
  }

  /* Bank change listener — clears error when a bank is picked */

  const bankEl = document.getElementById('ck-bank-select');

  if (bankEl) {
    bankEl.addEventListener('change', () => {
      if (bankEl.value) {
        bankEl.classList.remove('invalid');
        const err = document.getElementById('ck-bank-error');
        if (err) err.textContent = '';
      }
    });
  }

  /* Place Order */

  const placeBtn = document.getElementById('ck-place-btn');

  if (placeBtn) {
    placeBtn.addEventListener('click', handlePlaceOrder);
  }

  /* Contact modal */

  const contactClose    = document.getElementById('ck-contact-close');
  const contactCancel   = document.getElementById('ck-contact-cancel');
  const contactContinue = document.getElementById('ck-contact-continue');
  const contactModal    = document.getElementById('ck-contact-modal');

  if (contactClose)    contactClose.addEventListener('click', closeContactModal);
  if (contactCancel)   contactCancel.addEventListener('click', closeContactModal);
  if (contactContinue) contactContinue.addEventListener('click', handleContactContinue);

  if (contactModal) {
    contactModal.addEventListener('click', (e) => {
      if (e.target === contactModal) closeContactModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeContactModal();
  });
});