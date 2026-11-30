/* =========================================================
   CART SYSTEM
========================================================= */

let cart =
  JSON.parse(localStorage.getItem('cart'))
  || [];

cart = Array.isArray(cart)
  ? cart.filter(item => item && typeof item === 'object')
  : [];

localStorage.setItem('cart', JSON.stringify(cart));

let supabaseClient = null;
/* =========================================================
   EMAILJS
========================================================= */

function initializeSupabaseClient() {

  if (supabaseClient) {

    return supabaseClient;
  }

  if (
    typeof window.supabase === 'undefined'
    || typeof SUPABASE_URL === 'undefined'
    || typeof SUPABASE_ANON_KEY === 'undefined'
  ) {

    return null;
  }

  if (typeof window.supabase.createClient === 'function') {

    supabaseClient =
      window.supabase.createClient(
        SUPABASE_URL,
        SUPABASE_ANON_KEY
      );

  } else {

    supabaseClient =
      window.supabaseClient || null;
  }

  if (supabaseClient) {

    window.supabaseClient = supabaseClient;
  }

  return supabaseClient;
}


/* =========================================================
   DOM
========================================================= */

const cartItemsContainer =
  document.getElementById('cart-items');

const subtotalPrice =
  document.getElementById('subtotal-price');

const sstPrice =
  document.getElementById('sst-price');

const totalPrice =
  document.getElementById('total-price');


async function calculateItemCalories(item) {

  const itemName = item.name || '';
  const qty = Number(item.quantity || 1);

  /* =========================================================
     SMOOTHIE BYPASS
     Smoothies are composite drinks (fruit + milk + sugar + ice).
     Spoonacular's ingredient search matches the fruit only
     (e.g. "strawberry" = 46 kcal) and returns unrealistically
     low values for a full smoothie. Skip the API for smoothies
     and use the curated fallback directly.
  ========================================================= */

  let nutrition = null;

  {

    const fallbackMap = {
  /* ---- Coffee ---- */
  'americano': 10,
  'caffe latte': 150,
  'latte': 150,
  'buttermelt latte': 190,
  'coconut latte': 180,
  'banana latte': 200,
  'pear-cano': 20,
  'cappuccino': 130,
  'caramello cappuccino': 190,
  'hazelnut cappuccino': 190,
  'salted caramello cappuccino': 200,
  'caffe mochaccino': 220,
  'mochaccino': 220,
  'white mochaccino': 230,
  'caramello latte': 200,
  'hazelnut latte': 200,
  'salted caramello latte': 210,
  'vanilla latte': 180,
  'caffe matcha latte': 190,
  'matcha latte': 170,

  /* ---- Non-Coffee ---- */
  'chocolate': 200,
  'vanilla': 190,
  'caramello vanilla': 230,
  'vanilla chocolate': 220,
  'caramello chocolate': 240,
  'hazelnut chocolate': 240,
  'salted caramello chocolate': 250,
  'ice blended banana chocolate chip': 350,
  'ice blended double chocolate chip': 380,

  /* ---- Tea ---- */
  'teh tarik kaww': 140,
  'fresh lemon tea': 50,
  'fresh apple tea': 60,
  'ice blended hazelnut matcha': 320,
  'ice blended matcha choco chip': 350,

  /* ---- Smoothies ---- */
  'mango smoothie': 150,
  'strawberry smoothie': 130,
  'kiwi smoothie': 120,
  'lemonade smoothie': 90,
  'orange smoothie': 100
};

let baseCalories = 120;
const lowerName = itemName.toLowerCase().trim();

/* Exact match first — covers all 33 menu drinks correctly */
if (fallbackMap[lowerName] !== undefined) {

  baseCalories = fallbackMap[lowerName];

} else {

  /* Substring match, longest keys first — prevents
     'latte' matching before 'salted caramello latte' */
  const sortedKeys = Object.keys(fallbackMap)
    .sort((a, b) => b.length - a.length);

  for (const key of sortedKeys) {

    if (lowerName.includes(key)) {

      baseCalories = fallbackMap[key];
      break;
    }
  }
}

nutrition = {
  calories: baseCalories,
  protein: 0,
  carbs: 0,
  fat: 0
};
  }

  let calories = nutrition.calories;
  let protein = nutrition.protein || 0;
  let carbs = nutrition.carbs || 0;
  let fat = nutrition.fat || 0;

  const normalize = (str) =>
    str.toLowerCase().replace(/[\s/_-]+/g, '');

  // ========== MILK ==========
  const milkAdjustment = {
    name: item.milk || 'Fresh Milk',
    calories: 0
  };

  if (item.milk) {
    const milkKey = normalize(item.milk);

    if (milkKey.includes('oat')) {
      milkAdjustment.calories = 30;
      calories += 30;
    } else if (milkKey.includes('coconut')) {
      milkAdjustment.calories = 60;
      calories += 60;
    } else if (milkKey.includes('fresh')) {
      milkAdjustment.calories = 0;
    }
  }

  // ========== ADDONS ==========
  const addonBreakdown = [];

  if (item.addons && Array.isArray(item.addons)) {

    item.addons.forEach(addon => {

      const addonKey = normalize(addon);
      let addonCalories = 0;

      if (addonKey.includes('choc') || addonKey.includes('chip')) {
        addonCalories = 30;
      } else if (addonKey.includes('coffee') || addonKey.includes('shot')) {
        addonCalories = 5;
      } else if (addonKey.includes('sauce') || addonKey.includes('syrup')) {
        addonCalories = 20;
      } else if (addonKey.includes('whip') || addonKey.includes('cream')) {
        addonCalories = 50;
      }

      if (addonCalories > 0) {
        addonBreakdown.push({
          name: addon,
          calories: addonCalories
        });
        calories += addonCalories;
      }
    });
  }

  return {
    name: itemName,
    quantity: qty,
    baseCalories: nutrition.calories,
    milk: milkAdjustment,
    addons: addonBreakdown,
    subtotalCalories: calories,
    totalCalories: calories * qty,
    protein: protein * qty,
    carbs: carbs * qty,
    fat: fat * qty
  };
}


/* =========================================================
   RENDER CALORIE SUMMARY (Just the Button)
========================================================= */


async function renderCalorieSummary() {

  const container =
    document.getElementById('calorie-summary');

  if (!container) return;

  if (cart.length === 0) {

    container.innerHTML = '';
    return;
  }

  container.innerHTML = `

    <div class="calorie-loading">

      <p>...</p>

    </div>
  `;

  try {

    const breakdowns = [];

    for (const item of cart) {

      const breakdown =
        await calculateItemCalories(item);

      breakdowns.push(breakdown);
    }

    const totalCalories =
      breakdowns.reduce(
        (sum, b) => sum + b.totalCalories,
        0
      );

   container.innerHTML = `

  <button
    class="calorie-details-btn"
    onclick="showCalorieBreakdown()"
  >

    <i class="ph ph-fire"></i>

    View Calories

  </button>
`;

  } catch (error) {

    console.error(
      'Calorie calculation error:',
      error
    );

    container.innerHTML = '';
  }
}


/* =========================================================
   SHOW CALORIE BREAKDOWN MODAL
========================================================= */

window.showCalorieBreakdown = async function() {

  const modal =
    document.getElementById('calorie-modal');

  const modalBody =
    document.getElementById('calorie-modal-body');

  if (!modal || !modalBody) return;

  modal.classList.add('active');

  modalBody.innerHTML = `

    <div class="calorie-loading">

      <p>Calculating breakdown...</p>

    </div>
  `;

  try {

    const breakdowns = [];

    for (const item of cart) {

      const breakdown =
        await calculateItemCalories(item);

      breakdowns.push(breakdown);
    }

    const totalCalories =
      breakdowns.reduce(
        (sum, b) => sum + b.totalCalories,
        0
      );

    let html = '';

    breakdowns.forEach(breakdown => {

      html += `

        <div class="breakdown-item">

          <div class="breakdown-item-header">

            <span class="breakdown-item-name">

              ${breakdown.name} x${breakdown.quantity}

            </span>

            <span class="breakdown-item-total">

              ${Math.round(breakdown.totalCalories)} kcal

            </span>

          </div>

          <div class="breakdown-item-details">

            <div class="breakdown-row">

              <span>Base</span>

              <span>${breakdown.baseCalories} kcal</span>

            </div>

            ${

              breakdown.milk.calories !== 0
              ? `

                <div class="breakdown-row">

                  <span>Milk (${breakdown.milk.name})</span>

                  <span>${breakdown.milk.calories > 0 ? '+' : ''}${breakdown.milk.calories} kcal</span>

                </div>
              `
              : ''
            }

            ${

              breakdown.addons.map(addon => `

                <div class="breakdown-row">

                  <span>${addon.name}</span>

                  <span>+${addon.calories} kcal</span>

                </div>

              `).join('')
            }

          </div>

        </div>
      `;
    });

    html += `

      <div class="breakdown-total">

        <span>Total</span>

        <span>${Math.round(totalCalories)} kcal</span>

      </div>

<p class="breakdown-note">
  <strong>Estimated values only.</strong>
  Calculated from Spoonacular API data where available,
  with curated estimates for café-specific drinks.
  Not intended as nutritional advice.
</p>
    `;

    modalBody.innerHTML = html;

  } catch (error) {

    console.error(
      'Breakdown error:',
      error
    );

    modalBody.innerHTML = `

      <p>Unable to calculate breakdown.</p>
    `;
  }
};


/* =========================================================
   CLOSE CALORIE MODAL
========================================================= */

window.closeCalorieModal = function() {

  const modal =
    document.getElementById('calorie-modal');

  if (modal) {

    modal.classList.remove('active');
  }
};



/* =========================================================
   SAVE CART
========================================================= */

function saveCart() {

  localStorage.setItem(
    'cart',
    JSON.stringify(cart)
  );

  updateCartBadge();
  updateNavCart();
}


/* =========================================================
   UPDATE BADGE
========================================================= */

function updateCartBadge() {

  const badge =
    document.getElementById(
      'global-cart-count'
    );

  if (!badge) return;

  // Ensure we only count valid cart items
  const items = Array.isArray(cart)
    ? cart.filter(i => i && typeof i === 'object')
    : [];

  const totalItems = items.reduce(
    (sum, item) => sum + (Number(item.quantity) || 0),
    0
  );

  badge.innerText = totalItems;
}


/* =========================================================
   RENDER CART
========================================================= */

function renderCart() {

  const container = document.getElementById('cart-items');
  const emptyBox  = document.getElementById('cart-empty');
  const subtotalEl = document.getElementById('subtotal-price');
  const totalEl    = document.getElementById('total-price');
  const placeBtn   = document.getElementById('ck-place-btn');

  if (!container || !emptyBox) return;

  container.innerHTML = '';

  if (cart.length === 0) {

    emptyBox.style.display = 'block';

    if (subtotalEl) subtotalEl.textContent = 'RM 0.00';
    if (totalEl) totalEl.textContent = 'RM 0.00';
    if (placeBtn) placeBtn.disabled = true;
    renderCalorieSummary();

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
  renderCalorieSummary();
}


/* =========================================================
   REMOVE ADDON
========================================================= */

window.removeAddon = function(index, addonName) {

  const addonPrices = {
    'Choc Chip': 2,
    'Sauce/Syrup': 2,
    'Coffee Shot': 2.5,
    'Whipping Cream': 2.5
  };

  const item = cart[index];

  item.addons = Array.isArray(item.addons)
    ? item.addons.filter(addon => addon !== addonName)
    : [];

  const fallbackPrice = Object.entries(addonPrices).find(([name]) =>
    name.trim().toLowerCase() === String(addonName).trim().toLowerCase()
  )?.[1] ?? 0;

  const addonPrice = Number(
    item.addon_prices?.[addonName] ?? fallbackPrice
  );

  const removedAddonId = item.addon_id_map?.[addonName];
  if (removedAddonId != null && Array.isArray(item.addon_ids)) {
    item.addon_ids = item.addon_ids.filter(
      id => String(id) !== String(removedAddonId)
    );
  }

  if (item.addon_id_map) {
    delete item.addon_id_map[addonName];
  }

  if (item.addon_prices) {
    delete item.addon_prices[addonName];
  }

  item.price = Math.max(0, Number(item.price || 0) - addonPrice);

  saveCart();

  renderCart();
};

/* =========================================================
   EDIT ITEM
========================================================= */

window.editCartItem = function(index) {

  localStorage.setItem(
    'editingCartItem',
    JSON.stringify({

      item: cart[index],

      index: index,

      fromEdit: true
    })
  );

  window.location.href =
    'menu.html';
};


/* =========================================================
   UPDATE SUMMARY
========================================================= */

function updateSummary() {

  let subtotal = 0;

  cart.forEach(item => {

   subtotal +=
  Number(item.price || 0)
  *
  Number(item.quantity || 1);
  });

  const total =
  subtotal;

subtotalPrice.innerText =
  `RM ${Number(subtotal || 0).toFixed(2)}`;

if (sstPrice) {

  sstPrice.innerText = 'RM 0.00';
}

totalPrice.innerText =
  `RM ${Number(total || 0).toFixed(2)}`;
}


/* =========================================================
   CHANGE QUANTITY
========================================================= */

window.changeCartQty = function(index, change) {

  cart[index].quantity += change;

  if (cart[index].quantity <= 0) {

    cart.splice(index, 1);
  }

  saveCart();

  renderCart();
};


/* =========================================================
   REMOVE ITEM
========================================================= */

window.removeCartItem = function(index) {

  cart.splice(index, 1);

  saveCart();

  renderCart();
};


/* =========================================================
   PAYMENT METHOD
========================================================= */

window.selectPaymentMethod = function() {
  const fpxBtn = document.getElementById('payment-fpx');
  if (fpxBtn) fpxBtn.classList.add('active');
};


/* =========================================================
   TIME OPTIONS
========================================================= */

function generateTimeOptions() {

  const select =
    document.getElementById('pickup-time');

  if (!select) return;

  const times = [];

  for (let hour = 8; hour <= 16; hour++) {

    ['00', '30'].forEach(min => {

      if (
        hour === 16
        &&
        min === '30'
      ) return;

      const formatted =
        `${hour.toString().padStart(2,'0')}:${min}`;

      times.push(formatted);
    });
  }

  select.innerHTML =
    `
      <option value="">
        Choose a time...
      </option>
    `;

  times.forEach(time => {

    select.innerHTML += `
      <option value="${time}">
        ${time}
      </option>
    `;
  });
}


/* =========================================================
   VALIDATION
========================================================= */

function validateCheckout() {

  let valid = true;

  const name =
    document.getElementById('customer-name');

  const email =
    document.getElementById('customer-email');

  const phone =
    document.getElementById('customer-phone');


  /* RESET */

  document
    .querySelectorAll('.form-error')
    .forEach(error => {

      error.innerText = '';
    });

  document
    .querySelectorAll('.form-control')
    .forEach(input => {

      input.classList.remove(
        'invalid',
        'valid'
      );
    });

  /* NAME */

  if (name.value.trim() === '') {

    showError(
      name,
      'name-error',
      'Please enter your name.'
    );

    valid = false;

  } else {

    name.classList.add('valid');
  }

  /* EMAIL */

  const emailRegex =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (
    !emailRegex.test(email.value)
  ) {

    showError(
      email,
      'email-error',
      'Enter a valid email.'
    );

    valid = false;

  } else {

    email.classList.add('valid');
  }

  /* PHONE */

  const phoneRegex =
    /^[0-9]{9,12}$/;

  if (
    !phoneRegex.test(phone.value)
  ) {

    showError(
      phone,
      'phone-error',
      'Enter a valid phone number.'
    );

    valid = false;

  } else {

    phone.classList.add('valid');
  }


  return valid;
}


/* =========================================================
   SHOW ERROR
========================================================= */

function showError(
  input,
  errorId,
  message
) {

  input.classList.add('invalid');

  document.getElementById(
    errorId
  ).innerText = message;
}

/* =========================================================
   SEND RECEIPT EMAIL
========================================================= */

/* =========================================================
   CHECKOUT
========================================================= */

window.confirmCheckout = function() {

  const checkoutBtn = document.getElementById('ck-contact-continue');

  const client =
    initializeSupabaseClient();

  if (cart.length === 0) {

    alert(
      'Your cart is empty.'
    );

    return;
  }

  if (!validateCheckout()) {

    return;
  }

  if (!client) {

    alert(
      'Checkout service is not available. Please try again later.'
    );

    return;
  }

  const name =
    document.getElementById('customer-name')
      ?.value
      .trim();

  const email =
    document.getElementById('customer-email')
      ?.value
      .trim();

  const phone =
    document.getElementById('customer-phone')
      ?.value
      .trim();

  const pickupMode =
    document
      .getElementById('pickup-schedule')
      ?.classList
      .contains('active')
      ? 'schedule'
      : 'asap';

  const pickupDate =
    document.getElementById('pickup-date')
      ?.value;

  const pickupTime =
    document.getElementById('pickup-time')
      ?.value;

  // Keep the current checkout details available when the customer navigates away.
  try {
    sessionStorage.setItem('checkout_name', name || '');
    sessionStorage.setItem('checkout_email', email || '');
    sessionStorage.setItem('checkout_phone', phone || '');
    sessionStorage.setItem('checkout_pickup_mode', pickupMode);
    sessionStorage.setItem('checkout_pickup_date', pickupMode === 'schedule' ? (pickupDate || '') : '');
    sessionStorage.setItem('checkout_pickup_time', pickupMode === 'schedule' ? (pickupTime || '') : '');
  } catch (error) {
    console.warn('Unable to persist checkout details:', error);
  }

  let pickupDateTime = null;

  if (
    pickupMode === 'schedule'
    &&
    pickupDate
    &&
    pickupTime
  ) {

    const selectedPickupDateTime = new Date(`${pickupDate}T${pickupTime}:00`);
    if (Number.isNaN(selectedPickupDateTime.getTime()) || selectedPickupDateTime.getTime() <= Date.now()) {
      alert('Please choose a pickup date and time in the future.');
      return;
    }
    pickupDateTime = selectedPickupDateTime.toISOString();
  }

  const paymentMethod = 'fpx';

  // The customer selects their FPX bank on ToyyibPay's hosted checkout.
  const paymentDetails = { provider: 'ToyyibPay', status: 'pending', note: 'Awaiting secure ToyyibPay payment.' };

  

  let itemsPayload = [];

  if (checkoutBtn) {

    checkoutBtn.disabled = true;
    checkoutBtn.dataset.originalText =
      checkoutBtn.innerHTML;
    checkoutBtn.innerHTML = 'Placing order...';
  }

  (async () => {

    try {

      // Resolve products and add-ons against the live database catalogue.
      // The RPC recalculates every price server-side; browser cart prices
      // are display-only and are never sent as trusted order amounts.
      const { data: catalogue, error: catalogueError } = await client
        .from('menu')
        .select('id, name, category, available');

      if (catalogueError) {
        throw catalogueError;
      }

      const findCatalogueItem = (id, name, categoryFilter) => {
        if (id) {
          return (catalogue || []).find(item =>
            String(item.id) === String(id)
            && (!categoryFilter || item.category === categoryFilter)
          ) || null;
        }

        const normalizedName = String(name || '').trim().toLowerCase();
        return (catalogue || []).find(item =>
          String(item.name || '').trim().toLowerCase() === normalizedName
          && (!categoryFilter || item.category === categoryFilter)
        ) || null;
      };

      itemsPayload = cart.map((item, index) => {
        const menuItem = findCatalogueItem(item.menu_item_id, item.name, null);

        if (!menuItem || menuItem.category === 'Add On') {
          throw new Error(`Cart item ${index + 1} ("${item.name || 'Unknown item'}") no longer matches a menu product. Please remove it and add it again.`);
        }

        if (menuItem.available !== true) {
          throw new Error(`${menuItem.name} is currently unavailable. Please remove it from your cart.`);
        }

        const selectedAddonNames = [
          ...(item.milk ? [item.milk] : []),
          ...(Array.isArray(item.addons) ? item.addons : [])
        ];

        const addonIds = new Set(
          Array.isArray(item.addon_ids) ? item.addon_ids.map(String) : []
        );

        selectedAddonNames.forEach(addonName => {
          const addon = findCatalogueItem(null, addonName, 'Add On');
          if (!addon || addon.available !== true) {
            throw new Error(`The add-on "${addonName}" is no longer available. Please edit your cart item.`);
          }
          addonIds.add(String(addon.id));
        });

        const validatedAddonIds = [...addonIds].filter(Boolean);
        validatedAddonIds.forEach(id => {
          const addon = findCatalogueItem(id, null, 'Add On');
          if (!addon || addon.available !== true) {
            throw new Error('A selected add-on is no longer available. Please edit your cart item.');
          }
        });

        const quantity = Number(item.quantity);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
          throw new Error(`Invalid quantity for ${menuItem.name}. Quantity must be between 1 and 50.`);
        }

        return {
          name: menuItem.name,
          menu_item_id: menuItem.id,
          quantity,
          options: {
            temperature: item.temperature
              ? String(item.temperature).toLowerCase()
              : null,
            milk: item.milk || null,
            addon_ids: validatedAddonIds,
            addons: Array.isArray(item.addons) ? item.addons : [],
            notes: item.notes || ''
          }
        };
      });

      const { data, error } =
        await client.rpc(
          'create_customer_order',
          {
            p_customer_name: name,
            p_customer_email: email,
            p_customer_phone: phone,
            p_pickup_mode: pickupMode,
            p_pickup_time: pickupDateTime,
            p_payment_method: paymentMethod,
            p_payment_details: paymentDetails,
            p_items: itemsPayload
          }
        );

      if (error) {

        throw error;
      }

      const orderResult =
        Array.isArray(data)
          ? data[0]
          : data;

      if (!orderResult?.order_id || !orderResult?.tracking_token) {

        throw new Error(
          'Order creation did not return the required tracking details.'
        );
      }

      // Preserve the real order identifiers for the confirmation and tracking pages.
      try {
        sessionStorage.setItem('last_order_number', orderResult.order_number || String(orderResult.order_id));
        sessionStorage.setItem('last_order_id', String(orderResult.order_id));
        sessionStorage.setItem('last_tracking_token', orderResult.tracking_token);
        sessionStorage.setItem('last_queue_number', String(orderResult.queue_number || ''));
        sessionStorage.setItem('checkout_name', name || '');
        sessionStorage.setItem('checkout_email', email || '');
        sessionStorage.setItem('checkout_phone', phone || '');
      } catch (error) {
        console.warn('Unable to save order confirmation details:', error);
      }

      localStorage.removeItem('cart');

      const trackingPage = new URL('tracking.html', window.location.href);
      trackingPage.searchParams.set('orderId', String(orderResult.order_id));
      trackingPage.searchParams.set('token', String(orderResult.tracking_token));
      const confirmationPage = new URL('order-confirm.html', window.location.href);
      confirmationPage.searchParams.set('orderId', String(orderResult.order_id));
      confirmationPage.searchParams.set('token', String(orderResult.tracking_token));

      // The order is safely stored before the gateway is opened. If bill
      // creation fails, send the customer to tracking where payment can retry.
      try {
        if (!orderResult.tracking_token) {
          throw new Error('The order tracking token was not returned.');
        }
        const paymentResponse = await fetch(
          SUPABASE_URL + '/functions/v1/create-toyyibpay-bill',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: SUPABASE_ANON_KEY
            },
            body: JSON.stringify({
              kind: 'normal',
              order_key: String(orderResult.order_id),
              tracking_token: orderResult.tracking_token,
              return_page: confirmationPage.href
            })
          }
        );
        const paymentData = await paymentResponse.json().catch(() => ({}));
        if (!paymentResponse.ok || !paymentData.payment_url) {
          throw new Error(paymentData.error || 'Unable to open ToyyibPay.');
        }
        const paymentTarget = new URL(paymentData.payment_url);
        if (paymentTarget.origin !== 'https://dev.toyyibpay.com') {
          throw new Error('The payment provider returned an invalid URL.');
        }
        window.location.assign(paymentTarget.href);
      } catch (paymentError) {
        console.warn('ToyyibPay could not be opened; keeping the order available for retry:', paymentError);
        alert('Your order has been saved, but ToyyibPay could not be opened. You can continue or retry payment from your tracking page.');
        window.location.replace(trackingPage.href);
      }
      return;

    } catch (err) {

      console.error('Checkout failed:', err);

      alert(
        err?.message
        ||
        'Unable to place order right now. Please try again.'
      );

      if (checkoutBtn) {

        checkoutBtn.disabled = false;
        checkoutBtn.innerHTML =
          checkoutBtn.dataset.originalText
          ||
          'Place Order';
      }
    }
  })();
};


/* =========================================================
   INITIALIZE
========================================================= */


function setPickupMode(mode) {
  const ready = document.getElementById('pickup-ready');
  const scheduled = document.getElementById('pickup-schedule');
  const box = document.getElementById('ck-schedule');
  if (!ready || !scheduled || !box) return;
  ready.classList.toggle('active', mode === 'asap');
  scheduled.classList.toggle('active', mode === 'schedule');
  box.style.display = mode === 'schedule' ? 'grid' : 'none';

  try {
    sessionStorage.setItem('checkout_pickup_mode', mode);
    if (mode === 'asap') {
      sessionStorage.removeItem('checkout_pickup_date');
      sessionStorage.removeItem('checkout_pickup_time');
    }
  } catch (error) {
    console.warn('Unable to save pickup preference:', error);
  }
}
function openContactModal() {
  const modal = document.getElementById('ck-contact-modal');
  if (modal) { modal.classList.add('active'); document.body.style.overflow = 'hidden'; }

  // Restore customer details saved during an earlier checkout visit.
  try {
    const savedFields = [
      ['customer-name', 'checkout_name'],
      ['customer-email', 'checkout_email'],
      ['customer-phone', 'checkout_phone']
    ];
    savedFields.forEach(([fieldId, storageKey]) => {
      const field = document.getElementById(fieldId);
      const savedValue = sessionStorage.getItem(storageKey);
      if (field && savedValue && !field.value) field.value = savedValue;
    });
  } catch (error) {
    console.warn('Unable to restore saved checkout details:', error);
  }
}
function closeContactModal() {
  const modal = document.getElementById('ck-contact-modal');
  if (modal) { modal.classList.remove('active'); document.body.style.overflow = ''; }
}
function handlePlaceOrder() {
  if (!cart.length) { alert('Your cart is empty.'); return; }
  const scheduled = document.getElementById('pickup-schedule')?.classList.contains('active');
  const pickupDate = document.getElementById('pickup-date')?.value || '';
  const pickupTime = document.getElementById('pickup-time')?.value || '';
  if (scheduled && (!pickupDate || !pickupTime)) {
    alert('Please choose a pickup date and time.'); return;
  }

  try {
    sessionStorage.setItem('checkout_pickup_mode', scheduled ? 'schedule' : 'asap');
    sessionStorage.setItem('checkout_pickup_date', scheduled ? pickupDate : '');
    sessionStorage.setItem('checkout_pickup_time', scheduled ? pickupTime : '');
    sessionStorage.removeItem('checkout_bank');
  } catch (error) {
    console.warn('Unable to save pickup details:', error);
  }

  openContactModal();
}
function updateNavCart() {
  const badge = document.getElementById('bottom-nav-cart-count');
  const total = document.getElementById('bottom-nav-cart-total');
  if (!badge || !total) return;
  badge.textContent = cart.reduce((s,i)=>s+(Number(i.quantity)||0),0);
  total.textContent = `RM ${cart.reduce((s,i)=>s+(Number(i.quantity)||0)*(Number(i.price)||0),0).toFixed(2)}`;
}

document.addEventListener(
  'DOMContentLoaded',
  () => {

    generateTimeOptions();

    // Restore the last pickup selection and schedule values before wiring controls.
    try {
      const savedMode = sessionStorage.getItem('checkout_pickup_mode') || 'asap';
      const savedDate = sessionStorage.getItem('checkout_pickup_date') || '';
      const savedTime = sessionStorage.getItem('checkout_pickup_time') || '';
      const dateField = document.getElementById('pickup-date');
      const timeField = document.getElementById('pickup-time');
      if (dateField) dateField.value = savedDate;
      if (timeField && savedTime) timeField.value = savedTime;
      setPickupMode(savedMode);
    } catch (error) {
      setPickupMode('asap');
      console.warn('Unable to restore pickup preference:', error);
    }

    ['customer-name', 'customer-email', 'customer-phone'].forEach((fieldId, index) => {
      const storageKey = ['checkout_name', 'checkout_email', 'checkout_phone'][index];
      const field = document.getElementById(fieldId);
      if (!field) return;
      try {
        const savedValue = sessionStorage.getItem(storageKey);
        if (savedValue) field.value = savedValue;
      } catch (error) {
        console.warn('Unable to restore a saved customer field:', error);
      }
      field.addEventListener('input', () => {
        try { sessionStorage.setItem(storageKey, field.value); } catch (error) {
          console.warn('Unable to save customer checkout detail:', error);
        }
      });
    });

    document.getElementById('pickup-date')?.addEventListener('change', event => {
      try { sessionStorage.setItem('checkout_pickup_date', event.target.value); } catch (error) {}
    });
    document.getElementById('pickup-time')?.addEventListener('change', event => {
      try { sessionStorage.setItem('checkout_pickup_time', event.target.value); } catch (error) {}
    });

    document.getElementById('ck-place-btn')?.addEventListener('click', handlePlaceOrder);
    document.getElementById('ck-contact-continue')?.addEventListener('click', confirmCheckout);
    document.getElementById('ck-contact-close')?.addEventListener('click', closeContactModal);
    document.getElementById('ck-contact-cancel')?.addEventListener('click', closeContactModal);
    document.getElementById('pickup-ready')?.addEventListener('click', () => setPickupMode('asap'));
    document.getElementById('pickup-schedule')?.addEventListener('click', () => setPickupMode('schedule'));
    document.getElementById('ck-contact-modal')?.addEventListener('click', e => { if (e.target.id === 'ck-contact-modal') closeContactModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeContactModal(); });
    renderCart();

    updateCartBadge();
    updateNavCart();
  }
);