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
   CONTINUE → CREATE THE CUSTOMER ORDER IN SUPABASE
========================================================= */

function getCustomerSupabaseClient() {
  if (window.supabaseClient && typeof window.supabaseClient.rpc === 'function') {
    return window.supabaseClient;
  }

  if (
    window.supabase
    && typeof window.supabase.createClient === 'function'
    && typeof SUPABASE_URL !== 'undefined'
    && typeof SUPABASE_ANON_KEY !== 'undefined'
  ) {
    window.supabaseClient = window.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY
    );
    return window.supabaseClient;
  }

  return null;
}

function buildOrderItemsPayload() {
  return cart.map(item => {
    const selectedAddonNames = [
      ...(Array.isArray(item.addons) ? item.addons : []),
      ...(item.milk ? [item.milk] : [])
    ];
    const addonIds = Array.isArray(item.addon_ids) ? item.addon_ids : [];

    if (!item.menu_item_id) {
      throw new Error(`"${item.name || 'A cart item'}" is missing its menu database ID. Please remove it and add it again from the live menu.`);
    }
    if (addonIds.length !== selectedAddonNames.length || addonIds.some(id => !id)) {
      throw new Error(`An add-on selected for "${item.name}" is missing its database ID. Please edit the item and choose its add-ons again.`);
    }

    return {
      menu_item_id: String(item.menu_item_id),
      quantity: Math.max(1, Number.parseInt(item.quantity, 10) || 1),
      options: {
        temperature: String(item.temperature || '').toLowerCase(),
        addon_ids: addonIds.map(String),
        milk: item.milk || '',
        addons: Array.isArray(item.addons) ? item.addons : [],
        notes: item.notes || ''
      }
    };
  });
}

async function openToyyibPay(kind, orderKey, token) {
  const returnPage = new URL(kind === 'normal' ? 'tracking.html' : 'bulk-status.html', window.location.href);
  returnPage.search = '';
  returnPage.hash = '';
  const result = await fetch(SUPABASE_URL + '/functions/v1/create-toyyibpay-bill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify({ kind, order_key: String(orderKey), tracking_token: token, return_page: returnPage.href })
  });
  const data = await result.json();
  if (!result.ok || !data.payment_url) throw new Error(data.error || 'Unable to open payment.');
  const target = new URL(data.payment_url);
  if (target.origin !== 'https://dev.toyyibpay.com') throw new Error('Invalid payment URL.');
  window.location.assign(target.href);
}

async function handleContactContinue() {
  const contact = validateContact();
  if (!contact) return;

  const btn = document.getElementById('ck-contact-continue');
  const originalText = btn?.textContent || 'Continue';
  if (btn) {
    btn.textContent = 'Saving your order...';
    btn.disabled = true;
  }

  try {
    const client = getCustomerSupabaseClient();
    if (!client) {
      throw new Error('The ordering service is unavailable. Please refresh the page and try again.');
    }

    const bank = sessionStorage.getItem('checkout_bank') || '';
    const selectedPickupMode = sessionStorage.getItem('checkout_pickup_mode') || 'asap';
    const selectedPickupDate = sessionStorage.getItem('checkout_pickup_date') || '';
    const selectedPickupTime = sessionStorage.getItem('checkout_pickup_time') || '';

    let pickupTimestamp = null;
    if (selectedPickupMode === 'schedule') {
      if (!selectedPickupDate || !selectedPickupTime) {
        throw new Error('Please choose a valid pickup date and time.');
      }
      const localPickupDate = new Date(`${selectedPickupDate}T${selectedPickupTime}`);
      if (Number.isNaN(localPickupDate.getTime())) {
        throw new Error('The selected pickup date or time is invalid.');
      }
      pickupTimestamp = localPickupDate.toISOString();
    }

    const orderItems = buildOrderItemsPayload();
    // The RPC payload intentionally contains menu_item_id, quantity and options.
    // Prices and item names are looked up and calculated securely by the database,
    // so they are not expected in this transformed payload.
    if (!orderItems.length || orderItems.some(item =>
      !item.menu_item_id
      || !Number.isInteger(item.quantity)
      || item.quantity < 1
      || !item.options
      || !Array.isArray(item.options.addon_ids)
    )) {
      throw new Error('One or more cart items are invalid. Please remove and re-add the affected item from the live menu.');
    }

    const { data, error } = await client.rpc('create_customer_order', {
      p_customer_name: contact.name,
      p_customer_email: contact.email.toLowerCase(),
      p_customer_phone: contact.phone.startsWith('0')
        ? '+6' + contact.phone
        : (contact.phone.startsWith('+') ? contact.phone : '+60' + contact.phone),
      p_pickup_mode: selectedPickupMode,
      p_pickup_time: pickupTimestamp,
      p_payment_method: 'fpx',
      p_payment_details: {
        provider: 'ToyyibPay',
        bank,
        status: 'pending',
        note: 'Payment has not been completed.'
      },
      p_items: orderItems
    });

    if (error) {
      console.error('create_customer_order failed:', error);
      throw new Error(error.message || 'Unable to save your order.');
    }

    const createdOrder = Array.isArray(data) ? data[0] : data;
    if (!createdOrder?.order_id || !createdOrder?.tracking_token) {
      throw new Error('The database did not return a valid order confirmation. Please contact the café before retrying.');
    }

    // Save the real database identifiers for the confirmation/tracking page.
    sessionStorage.setItem('last_order_number', createdOrder.order_number || String(createdOrder.order_id));
    sessionStorage.setItem('last_order_id', String(createdOrder.order_id));
    sessionStorage.setItem('last_tracking_token', createdOrder.tracking_token);
    sessionStorage.setItem('last_queue_number', String(createdOrder.queue_number || ''));
    sessionStorage.setItem('checkout_name', contact.name);
    sessionStorage.setItem('checkout_email', contact.email.toLowerCase());
    sessionStorage.setItem('checkout_phone', contact.phone);

    // The saved order remains pending until the verified gateway callback.
    localStorage.removeItem('cart');
    cart = [];
    updateNavCart();
    closeContactModal();

    // WhatsApp is best-effort and must not undo a successfully saved order.
    try {
      const formattedPhone = contact.phone.startsWith('0')
        ? '+6' + contact.phone
        : (contact.phone.startsWith('+') ? contact.phone : '+60' + contact.phone);
      const configuredApiBase = document.querySelector('meta[name="admin-api-base-url"]')?.content?.trim();
      const apiBase = configuredApiBase
        || (window.location?.origin && window.location.origin !== 'null' && !window.location.origin.startsWith('file:')
          ? window.location.origin.replace(/\/$/, '')
          : 'http://127.0.0.1:8787');
      const notifyResponse = await fetch(`${apiBase.replace(/\/$/, '')}/admin-api/send-whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: formattedPhone,
          notification_type: 'order_placed',
          reference: createdOrder.order_number,
          customer_name: contact.name
        })
      });
      if (!notifyResponse.ok) {
        console.warn('Order saved, but WhatsApp notification failed:', notifyResponse.status);
      }
    } catch (notifyError) {
      console.warn('Order saved, but WhatsApp notification could not be sent:', notifyError);
    }

    try {
      await openToyyibPay('normal', createdOrder.order_id, createdOrder.tracking_token);
    } catch (paymentError) {
      console.warn('Saved order is awaiting payment; redirecting to retry page.');
      window.location.href = `tracking.html?orderId=${encodeURIComponent(createdOrder.order_id)}&token=${encodeURIComponent(createdOrder.tracking_token)}`;
    }
  } catch (error) {
    console.error('Customer order submission failed:', error);
    showCartError(error.message || 'Unable to place your order. Your cart has been kept so you can try again.');
    if (btn) {
      btn.textContent = originalText;
      btn.disabled = false;
    }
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