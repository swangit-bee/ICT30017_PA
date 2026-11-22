/* =========================================================
   CART & CHECKOUT
   Cart → Place Order → Contact Modal → ToyyibPay -> Tracking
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

  cart.forEach((item, index) => {

    const qty = Number(item.quantity) || 1;
    const unit = Number(item.price) || 0;
    const line = qty * unit;

    subtotal += line;

    /* BUILD TAGS */

    const tags = [];

    if (item.temperature) {
      tags.push({
        label: item.temperature,
        addon: null
      });
    }

    if (item.milk) {
      tags.push({
        label: item.milk,
        addon: null
      });
    }

    if (Array.isArray(item.addons)) {
      item.addons.forEach(addon => {
        tags.push({
          label: addon,
          addon: addon
        });
      });
    }

    const tagsHTML = tags.map(tag => {

      if (tag.addon) {
        return `
          <span class="ck-item-tag">
            ${tag.label}
            <button
              type="button"
              onclick="removeAddon(${index}, '${tag.addon}')"
              aria-label="Remove ${tag.addon}"
            >
              <i class="ph ph-x"></i>
            </button>
          </span>
        `;
      }

      return `
        <span class="ck-item-tag">${tag.label}</span>
      `;
    }).join('');

    /* BUILD CARD */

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

        <h3 class="ck-item-name">${item.name || 'Item'}</h3>

        <div class="ck-item-price-label">
          RM ${unit.toFixed(2)}
        </div>

        ${tagsHTML ? `<div class="ck-item-tags">${tagsHTML}</div>` : ''}

      </div>

      <div class="ck-item-right">

        <div class="ck-qty-control">
          <button
            type="button"
            class="ck-qty-btn"
            onclick="changeCartQty(${index}, -1)"
            aria-label="Decrease quantity"
          >−</button>

          <span class="ck-qty-value">${qty}</span>

          <button
            type="button"
            class="ck-qty-btn"
            onclick="changeCartQty(${index}, 1)"
            aria-label="Increase quantity"
          >+</button>
        </div>

        <div class="ck-item-total">
          RM ${line.toFixed(2)}
        </div>

        <div class="ck-item-actions">
          <button
            type="button"
            class="ck-action-btn ck-edit-btn"
            onclick="editCartItem(${index})"
          >
            <i class="ph ph-pencil-simple"></i>
            Edit
          </button>

          <button
            type="button"
            class="ck-action-btn ck-remove-btn"
            onclick="removeCartItem(${index})"
          >
            <i class="ph ph-trash"></i>
            Remove
          </button>
        </div>

      </div>
    `;

    container.appendChild(card);
  });

  if (subtotalEl) subtotalEl.textContent = `RM ${subtotal.toFixed(2)}`;
  if (totalEl)    totalEl.textContent    = `RM ${subtotal.toFixed(2)}`;
}

/* =========================================================
   CHANGE QUANTITY
========================================================= */

function changeCartQty(index, delta) {

  if (!cart[index]) return;

  const current = Number(cart[index].quantity) || 1;
  const next = current + delta;

  if (next <= 0) {
    cart.splice(index, 1);
  } else {
    cart[index].quantity = next;
  }

  saveCart();
  renderCart();
  updateNavCart();
}

/* =========================================================
   REMOVE ITEM
========================================================= */

function removeCartItem(index) {

  if (!cart[index]) return;

  const name = cart[index].name || 'Item';

  const confirmed = confirm(`Remove "${name}" from your cart?`);

  if (!confirmed) return;

  cart.splice(index, 1);

  saveCart();
  renderCart();
  updateNavCart();
}

/* =========================================================
   REMOVE SINGLE ADDON
========================================================= */

function removeAddon(index, addonName) {

  if (!cart[index]) return;

  const item = cart[index];

  /* ADDON PRICES — must match menu.js */

  const addonPrices = {
    'Choco Chip': 2,
    'Choco chip': 2,
    'Coffee Shot': 2.5,
    'Coffee shot': 2.5,
    'Sauce/Syrup': 2,
    'Sauce / syrup': 2,
    'Whipping Cream': 2.5
  };

  const addonPrice = addonPrices[addonName] || 0;

  item.addons = (item.addons || []).filter(a => a !== addonName);

  item.price = Math.max(0, (Number(item.price) || 0) - addonPrice);

  saveCart();
  renderCart();
  updateNavCart();
}

/* =========================================================
   EDIT ITEM → REDIRECT TO MENU
========================================================= */

function editCartItem(index) {

  if (!cart[index]) return;

  /* Save the item + index so menu.js can restore it */

  localStorage.setItem(
    'editingCartItem',
    JSON.stringify({
      item: cart[index],
      index: index,
      fromEdit: true
    })
  );

  /* Redirect to menu — menu.js will open the modal */

  window.location.href = 'menu.html';
}

/* =========================================================
   SAVE CART
========================================================= */

function saveCart() {
  localStorage.setItem('cart', JSON.stringify(cart));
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
   PLACE ORDER
========================================================= */

function handlePlaceOrder() {

  hideCartError();

  if (cart.length === 0) {
    showCartError('Your cart is empty. Add items before placing an order.');
    return;
  }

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

  sessionStorage.setItem('checkout_pickup_mode', pickupMode);
  sessionStorage.setItem('checkout_pickup_date', pickupDate);
  sessionStorage.setItem('checkout_pickup_time', pickupTime);
  sessionStorage.setItem('checkout_bank', bank);

  openContactModal();
}

/* =========================================================
   CONTINUE → CALL SUPABASE BACKEND + REDIRECT
========================================================= */

async function handleContactContinue() {

  const contact = validateContact();

  if (!contact) return;

  const btn = document.getElementById('ck-contact-continue');
  const originalText = btn.textContent;

  // Show loading state
  btn.textContent = 'Redirecting to ToyyibPay...';
  btn.disabled = true;

  // Prepare data
  const bank = sessionStorage.getItem('checkout_bank') || 'FPX';
  const pickupMode = sessionStorage.getItem('checkout_pickup_mode') || 'asap';
  const totalString = document.getElementById('ck-total').textContent;
  const totalAmount = parseFloat(totalString.replace('RM ', '')) || 0;

  const orderNumber = `#MC-${String(Math.floor(Math.random() * 9000) + 1000)}`;
  sessionStorage.setItem('last_order_number', orderNumber);

  // Format phone for Twilio/Backend (+60)
  let formattedPhone = contact.phone.trim();
  if (formattedPhone.startsWith('0')) {
    formattedPhone = '+6' + formattedPhone;
  } else if (!formattedPhone.startsWith('+')) {
    formattedPhone = '+60' + formattedPhone;
  }

  const orderPayload = {
    order_number: orderNumber,
    customer_name: contact.name,
    customer_email: contact.email.toLowerCase(),
    customer_phone: formattedPhone,
    amount: totalAmount
  };

  try {
    // CALL SUPABASE EDGE FUNCTION
    const response = await fetch('https://oxbsomwdiaojhptewbks.supabase.co/functions/v1/create-toyyibpay-bill', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': 'sb_publishable_r904wCgVF2-LjaAWYk6m7Q_phdf5_Wn' 
      },
      body: JSON.stringify(orderPayload)
    });

    const data = await response.json();

    if (response.ok && data.payment_url) {

      // Send the order-received WhatsApp notification without changing the ToyyibPay flow.
      // The payment URL creation and redirect remain exactly as before.
      try {
        const apiBase = document.querySelector('meta[name="admin-api-base-url"]')?.content?.trim()
          || 'http://127.0.0.1:8787';
        const notifyResponse = await fetch(`${apiBase.replace(/\\/$/, '')}/admin-api/send-whatsapp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: formattedPhone,
            notification_type: 'order_placed',
            reference: orderNumber,
            customer_name: contact.name
          })
        });
        const notifyResult = await notifyResponse.json().catch(() => ({}));
        if (!notifyResponse.ok || !notifyResult.ok) {
          console.error('Order WhatsApp notification failed:', notifyResult.error || notifyResponse.statusText);
        }
      } catch (notifyError) {
        // Notification failure must never block the existing payment redirect.
        console.error('Order WhatsApp notification error:', notifyError);
      }

      // Success: Clear cart
      localStorage.removeItem('cart');
      cart = [];
      
      // Save contact for tracking page
      sessionStorage.setItem('checkout_name', contact.name);
      sessionStorage.setItem('checkout_email', contact.email.toLowerCase());
      sessionStorage.setItem('checkout_phone', contact.phone);
      
      // Redirect to ToyyibPay
      window.location.href = data.payment_url;
      
    } else {
      alert('Failed to create payment bill. Please try again.');
      btn.textContent = originalText;
      btn.disabled = false;
    }

  } catch (error) {
    console.error('Payment error:', error);
    alert('Network error. Please check your internet connection.');
    btn.textContent = originalText;
    btn.disabled = false;
  }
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

  /* Bank change listener */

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