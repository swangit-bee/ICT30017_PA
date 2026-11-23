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

  if (!cartItemsContainer) return;

  /* =========================================================
     EMPTY CART
  ========================================================= */

  if (cart.length === 0) {

    /* HIDE CHECKOUT SECTIONS */

    const cartBoxes =
      document.querySelectorAll(
        '.cart-left .cart-box'
      );

    cartBoxes.forEach((box, index) => {

      /* KEEP ONLY FIRST BOX */

      if (index !== 0) {

        box.style.display = 'none';
      }
    });

    /* HIDE SUMMARY */

    const summary =
      document.querySelector(
        '.cart-right'
      );

    if (summary) {

      summary.style.display = 'none';
    }

    /* EMPTY STATE */

    cartItemsContainer.innerHTML = `

      <div class="empty-cart">

        <div class="empty-cart-icon">

          <i class="ph ph-shopping-cart"></i>

        </div>

        <h3>Your cart is empty</h3>

        <p>
          Add your favorite drinks from our menu to start your order!
        </p>

        <a
          href="menu.html"
          class="btn btn-primary"
        >

          <i class="ph ph-coffee"></i>

          Browse Menu

        </a>

      </div>
    `;

    updateSummary();
    renderCalorieSummary();

    return;
  }

  /* =========================================================
     SHOW CHECKOUT SECTIONS
  ========================================================= */

  const cartBoxes =
    document.querySelectorAll(
      '.cart-left .cart-box'
    );

  cartBoxes.forEach(box => {

    box.style.display = '';
  });

  const summary =
    document.querySelector(
      '.cart-right'
    );

  if (summary) {

    summary.style.display = '';
  }

  /* ITEMS */

  cartItemsContainer.innerHTML =
    cart.map((item, index) => {

      const itemPrice =
  Number(item.price || 0);

const itemQty =
  Number(item.quantity || 1);

const itemTotal =
  itemPrice * itemQty;

      return `

        <div class="cart-item">

          <!-- IMAGE -->
          <img
            src="${item.image}"
            alt="${item.name}"
            class="cart-item-image"
          >

          <!-- INFO -->
          <div class="cart-item-info">

            <h3 class="cart-item-name">
              ${item.name}
            </h3>

            <p class="cart-item-price">
              RM ${Number(item.price || 0).toFixed(2)}
            </p>

            <!-- TAGS -->
            <div class="cart-tags">

              ${
                item.temperature
                ? `
                  <span class="cart-tag">
                    ${item.temperature}
                  </span>
                `
                : ''
              }

              ${
                item.milk
                ? `
                  <span class="cart-tag">
                    ${item.milk}
                  </span>
                `
                : ''
              }

              ${
                item.addons?.map(addon => `

                  <span class="cart-tag addon-tag">

                    ${addon}

                    <button
                      class="addon-remove-btn"
                      onclick="removeAddon(${index}, '${addon}')"
                    >

                      <i class="ph ph-x"></i>

                    </button>

                  </span>

                `).join('')
              }

            </div>

            <!-- NOTES -->
            ${
              item.notes
              ? `
                <p class="cart-notes">
                  "${item.notes}"
                </p>
              `
              : ''
            }

          </div>

          <!-- ACTIONS -->
          <div class="cart-item-actions">

            <!-- QUANTITY -->
            <div class="modal-qty-control">

              <button
                class="modal-qty-btn"
                onclick="changeCartQty(${index}, -1)"
              >

                <i class="ph ph-minus"></i>

              </button>

              <span class="modal-qty-val">
                ${item.quantity}
              </span>

              <button
                class="modal-qty-btn"
                onclick="changeCartQty(${index}, 1)"
              >

                <i class="ph ph-plus"></i>

              </button>

            </div>

            <!-- TOTAL -->
            <div class="item-total">

              RM ${Number(itemTotal || 0).toFixed(2)}

            </div>

            <!-- EDIT -->
            <button
              class="edit-btn"
              onclick="editCartItem(${index})"
            >

              <i class="ph ph-pencil-simple"></i>

              Edit

            </button>

            <!-- REMOVE -->
            <button
              class="remove-btn"
              onclick="removeCartItem(${index})"
            >

              <i class="ph ph-trash"></i>

              Remove

            </button>

          </div>

        </div>
      `;
    }).join('');

  updateSummary();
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

window.selectPaymentMethod = function(type) {

  const fpxBtn =
    document.getElementById(
      'payment-fpx'
    );

  const ewalletBtn =
    document.getElementById(
      'payment-ewallet'
    );

  const bankWrapper =
    document.getElementById(
      'bank-select-wrapper'
    );

  const ewalletWrapper =
    document.getElementById(
      'ewallet-select-wrapper'
    );

  /* RESET */

  fpxBtn.classList.remove(
    'active'
  );

  ewalletBtn.classList.remove(
    'active'
  );

  bankWrapper.classList.remove(
    'active'
  );

  ewalletWrapper.classList.remove(
    'active'
  );

  /* SHOW SELECTED */

  if (type === 'fpx') {

    fpxBtn.classList.add(
      'active'
    );

    bankWrapper.classList.add(
      'active'
    );

  } else {

    ewalletBtn.classList.add(
      'active'
    );

    ewalletWrapper.classList.add(
      'active'
    );
  }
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

  const checkoutBtn =
    document.querySelector(
      '.btn.btn-primary.btn-block'
    );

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

  let pickupDateTime = null;

  if (
    pickupMode === 'schedule'
    &&
    pickupDate
    &&
    pickupTime
  ) {

    pickupDateTime =
      new Date(
        `${pickupDate}T${pickupTime}:00`
      ).toISOString();
  }

  const paymentMethod =
    document
      .getElementById('payment-fpx')
      ?.classList
      .contains('active')
      ? 'fpx'
      : 'ewallet';

  const bank =
    document.getElementById('bank-select')
      ?.value
      ?.trim();

  const ewallet =
    document.getElementById('ewallet-select')
      ?.value
      ?.trim();

  const paymentDetails =
    paymentMethod === 'fpx'
      ? { bank }
      : { ewallet };

  if (paymentMethod === 'fpx' && !bank) {
    alert('Please choose your bank before placing the order.');
    document.getElementById('bank-select')?.focus();
    return;
  }

  if (paymentMethod === 'ewallet' && !ewallet) {
    alert('Please choose your e-wallet before placing the order.');
    document.getElementById('ewallet-select')?.focus();
    return;
  }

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

      if (!orderResult?.order_id) {

        throw new Error(
          'Order creation returned an empty response.'
        );
      }

      localStorage.removeItem('cart');
      
      const params =
        new URLSearchParams({
          orderId: orderResult.order_id,
          token: orderResult.tracking_token || ''
        });

      window.location.replace(
        `tracking.html?${params.toString()}`
      );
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

document.addEventListener(
  'DOMContentLoaded',
  () => {

    generateTimeOptions();

    renderCart();

    updateCartBadge();
  }
);