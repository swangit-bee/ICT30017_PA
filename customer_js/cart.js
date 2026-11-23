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

let checkoutSettings={orders:{enableASAP:true,enableScheduled:true,minLead:60,maxAdvance:7,maxPerSlot:10},hours:[],storefront:{status:'open',pauseMessage:''}};
let pickupSlotsLoading=false;
const KUCHING_ZONE='Asia/Kuching';
function kuchingToday(){
 return new Intl.DateTimeFormat('en-CA',{timeZone:KUCHING_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}
function kuchingDatePlusDays(days){
 const [year,month,day]=kuchingToday().split('-').map(Number);
 const date=new Date(Date.UTC(year,month-1,day+Number(days||0)));
 return date.toISOString().slice(0,10);
}
function getKuchingDayName(dateString){
 const [year,month,day]=dateString.split('-').map(Number);
 return new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long'}).format(new Date(Date.UTC(year,month-1,day,12)));
}
function getHoursForDate(dateString){
 const day=getKuchingDayName(dateString);
 return (checkoutSettings.hours||[]).find(row=>String(row.day||'').toLowerCase()===day.toLowerCase()&&row.open===true)||null;
}
function isKuchingStoreOpenNow(){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:KUCHING_ZONE,weekday:'long',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
 const value=Object.fromEntries(parts.map(part=>[part.type,part.value]));
 const row=(checkoutSettings.hours||[]).find(item=>String(item.day||'').toLowerCase()===String(value.weekday||'').toLowerCase()&&item.open===true);
 if(!row||!row.from||!row.to)return false;
 const nowMinutes=Number(value.hour)*60+Number(value.minute);
 const openMinutes=Number(row.from.slice(0,2))*60+Number(row.from.slice(3,5));
 const closeMinutes=Number(row.to.slice(0,2))*60+Number(row.to.slice(3,5));
 return nowMinutes>=openMinutes&&nowMinutes<closeMinutes;
}
function selectPickupOption(mode){
 const asap=document.getElementById('pickup-asap'),scheduled=document.getElementById('pickup-schedule');
 const panel=document.getElementById('scheduled-pickup-panel');
 if(mode==='asap'&&(!checkoutSettings.orders.enableASAP||!isKuchingStoreOpenNow()))return;
 if(mode==='schedule'&&!checkoutSettings.orders.enableScheduled)return;
 asap?.classList.toggle('active',mode==='asap');
 scheduled?.classList.toggle('active',mode==='schedule');
 if(panel)panel.hidden=mode!=='schedule';
 if(mode==='schedule')loadAvailablePickupSlots().catch(error=>showPickupSettingsMessage(error.message,true));
}
function showPickupSettingsMessage(message,isError=false){
 const el=document.getElementById('pickup-settings-note');if(!el)return;
 el.textContent=message;el.style.color=isError?'#b42318':'';
}
function applyCheckoutAvailability(){
 const asap=document.getElementById('pickup-asap'),scheduled=document.getElementById('pickup-schedule');
 const paused=checkoutSettings.storefront?.status==='paused';
 const asapAvailable=Boolean(checkoutSettings.orders.enableASAP)&&isKuchingStoreOpenNow()&&!paused;
 const scheduledAvailable=Boolean(checkoutSettings.orders.enableScheduled)&&!paused;
 if(asap)asap.hidden=!asapAvailable;
 if(scheduled)scheduled.hidden=!scheduledAvailable;
 if(paused){
  showPickupSettingsMessage(checkoutSettings.storefront.pauseMessage||'Online ordering is temporarily paused. Please check back soon.',true);
  asap?.classList.remove('active');scheduled?.classList.remove('active');
  const panel=document.getElementById('scheduled-pickup-panel');if(panel)panel.hidden=true;
  return;
 }
 if(!checkoutSettings.orders.enableASAP&&!checkoutSettings.orders.enableScheduled){
  showPickupSettingsMessage('Online ordering is currently unavailable. Please contact the cafe.',true);
  return;
 }
 if(!asapAvailable&&scheduledAvailable){
  selectPickupOption('schedule');
 }else if(asapAvailable){
  selectPickupOption('asap');
 }else if(scheduledAvailable){
  selectPickupOption('schedule');
  showPickupSettingsMessage('The cafe is currently outside ASAP pickup hours. Choose an available scheduled pickup slot.');
 }else{
  showPickupSettingsMessage('M Coffee is currently closed. Please return during operating hours.');
 }
}
async function loadAvailablePickupSlots(){
 const client=initializeSupabaseClient();
 const dateInput=document.getElementById('pickup-date'),timeSelect=document.getElementById('pickup-time');
 if(!client||!dateInput||!timeSelect)return;
 const date=dateInput.value;
 if(!date){timeSelect.innerHTML='<option value="">Choose a date first</option>';return;}
 const dayHours=getHoursForDate(date);
 if(!dayHours){
  dateInput.setCustomValidity('M Coffee is closed on '+getKuchingDayName(date)+'. Choose an open day.');
  dateInput.reportValidity();
  dateInput.value='';
  dateInput.setCustomValidity('');
  timeSelect.innerHTML='<option value="">Choose an open day</option>';
  showPickupSettingsMessage('M Coffee is closed on '+getKuchingDayName(date)+'. Choose another date.',true);
  return;
 }
 dateInput.setCustomValidity('');
 if(date<kuchingToday()||date>kuchingDatePlusDays(checkoutSettings.orders.maxAdvance)){
  timeSelect.innerHTML='<option value="">Date outside booking window</option>';
  showPickupSettingsMessage('Choose a date within the allowed advance booking window.',true);
  return;
 }
 pickupSlotsLoading=true;timeSelect.disabled=true;timeSelect.innerHTML='<option value="">Loading available slots…</option>';
 try{
  const {data,error}=await client.rpc('get_public_pickup_slots',{p_date:date});
  if(error)throw error;
  const slots=Array.isArray(data)?data:[];
  timeSelect.innerHTML=slots.length?'<option value="">Choose an available time…</option>'+slots.map(slot=>'<option value="'+String(slot.time).replace(/[^0-9:]/g,'')+'">'+String(slot.time)+' ('+(Number(slot.remaining)||0)+' left)</option>').join(''):'<option value="">No available slots on this date</option>';
  showPickupSettingsMessage(slots.length?'Available slots follow Asia/Kuching hours, a minimum lead time of '+checkoutSettings.orders.minLead+' minutes, and a '+checkoutSettings.orders.maxAdvance+'-day booking window.':'No available pickup slots. Choose another date.');
 }catch(error){timeSelect.innerHTML='<option value="">Unable to load slots</option>';throw error;}
 finally{pickupSlotsLoading=false;timeSelect.disabled=false;}
}
async function initializeCheckoutSettings(){
 const client=initializeSupabaseClient();if(!client)return;
 const {data,error}=await client.rpc('get_public_order_settings');
 if(error){console.warn('[Checkout] Unable to load order settings; server will validate at checkout.',error);return;}
 checkoutSettings={...checkoutSettings,...(data||{}),orders:{...checkoutSettings.orders,...(data?.orders||{})},storefront:{...checkoutSettings.storefront,...(data?.storefront||{})}};
 const date=document.getElementById('pickup-date');
 if(date){
  date.min=kuchingToday();
  date.max=kuchingDatePlusDays(checkoutSettings.orders.maxAdvance);
  date.addEventListener('change',()=>loadAvailablePickupSlots().catch(error=>showPickupSettingsMessage(error.message,true)));
 }
 applyCheckoutAvailability();
}

/* =========================================================
   EMAILJS
========================================================= */

emailjs.init(
  'FVayC4kJwEUoTynMh'
);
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


function escapeCalorieText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function calculateItemCalories(item) {

  const itemName = String(item.name || 'Menu item');
  const qty = Math.max(1, Math.min(50, Number.parseInt(item.quantity, 10) || 1));

  /* =========================================================
     SMOOTHIE BYPASS
     Smoothies are composite drinks (fruit + milk + sugar + ice).
     Nutrition API calls are intentionally not made from the browser. Use the curated café fallback estimates.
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

              ${escapeCalorieText(breakdown.name)} x${breakdown.quantity}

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

                  <span>Milk (${escapeCalorieText(breakdown.milk.name)})</span>

                  <span>${breakdown.milk.calories > 0 ? '+' : ''}${breakdown.milk.calories} kcal</span>

                </div>
              `
              : ''
            }

            ${

              breakdown.addons.map(addon => `

                <div class="breakdown-row">

                  <span>${escapeCalorieText(addon.name)}</span>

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
  Calculated from curated café menu estimates; no third-party API key is used in the browser.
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

window.removeAddon = async function(index, addonName) {
  const item=cart[index];if(!item)return;
  const client=initializeSupabaseClient();
  try{
    if(client&&Array.isArray(item.addonIds)&&item.addonIds.length){
      const {data,error}=await client.from('menu').select('id,name').in('id',item.addonIds);
      if(error)throw error;
      const match=(data||[]).find(row=>String(row.name).trim().toLowerCase()===String(addonName).trim().toLowerCase());
      if(match)item.addonIds=item.addonIds.filter(id=>id!==match.id);
    }
    item.addons=(item.addons||[]).filter(addon=>addon!==addonName);
    if(client)await refreshCartPricing(client);
    saveCart();renderCart();updateSummary();
    renderCalorieSummary();
  }catch(error){console.error('[Cart] Unable to remove add-on:',error);alert('Unable to update this add-on. Please refresh your cart and try again.');}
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

  /* PICKUP */
  const pickupMode = document.getElementById('pickup-schedule')?.classList.contains('active') ? 'schedule' : 'asap';
  if (pickupMode === 'schedule') {
    const pickupDate = document.getElementById('pickup-date')?.value;
    const pickupTime = document.getElementById('pickup-time')?.value;
    if (!pickupDate || !pickupTime) {
      const input = document.getElementById(!pickupDate ? 'pickup-date' : 'pickup-time');
      showError(input, !pickupDate ? 'pickup-date-error' : 'pickup-time-error', 'Choose an available scheduled pickup date and time.');
      valid = false;
    }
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


  const paymentMethod = document.getElementById('payment-fpx')?.classList.contains('active') ? 'fpx' : 'ewallet';
  const paymentChoice = paymentMethod === 'fpx' ? document.getElementById('bank-select')?.value : document.getElementById('ewallet-select')?.value;
  if (!paymentChoice) {
    const selector = document.getElementById(paymentMethod === 'fpx' ? 'bank-select' : 'ewallet-select');
    showError(selector, 'payment-error', paymentMethod === 'fpx' ? 'Choose your bank.' : 'Choose your e-wallet.');
    valid = false;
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

async function sendReceiptEmail(order) {

  if (!order) return;

  try {

    const BASE_URL =
      'https://symptom-musty-rockstar.ngrok-free.dev';

    const templateParams = {

      customer_name:
        order.customer_name || 'Customer',

      email:
        order.customer_email || '',

      order_id:
        order.order_number
        ||
        order.order_code
        ||
        order.order_id
        ||
        '',

      queue_number:
        order.queue_number || '',

      pickup_location:
      'Swinburne University, Borneo Atrium (Below The Junction)',

      total_price:
        Number(order.total || 0).toFixed(2),

      logo_url:
'https://res.cloudinary.com/dj7porjaj/image/upload/v1779037888/Mcafe_logo_vvsyja.png',

      tracking_url:
`${BASE_URL}/tracking.html?orderId=${order.order_id}&token=${order.tracking_token}`,

      orders:

        order.items?.map(item => {

          const options =
            item.options || {};

          const customization = [];

          if (options.temperature) {

            customization.push(
              options.temperature
            );

          }

          if (options.milk) {

            customization.push(
              options.milk
            );

          }

          if (
            Array.isArray(options.addons)
            &&
            options.addons.length
          ) {

            customization.push(
              options.addons.join(', ')
            );

          }

          if (options.notes) {

            customization.push(
              `Note: ${options.notes}`
            );

          }

          return {

            name:
              item.name || '',

            units:
              item.quantity || 1,

            price:
              Number(item.price || 0).toFixed(2),

            customization:
              customization.join(' • ')
              || 'No customization'

          };

        }) || []

    };

    await emailjs.send(
      'service_eex1gag',
      'template_63k3bbr',
      templateParams
    );

    console.log(
      'Receipt email sent'
    );

  } catch (error) {

    console.error(
      'EmailJS Error:',
      error
    );

  }

}


function normalizeMenuLookupName(value) {
  return String(value || '').trim().toLocaleLowerCase().replace(/\\s+/g, ' ');
}

async function refreshCartPricing(client) {
  if (!Array.isArray(cart) || cart.length === 0) {
    throw new Error('Your cart is empty.');
  }

  // Read the current menu as the source of truth. This also lets us safely
  // migrate older localStorage cart entries that predate menuItemId/addonIds.
  const { data, error } = await client
    .from('menu')
    .select('id,name,category,price_hot,price_cold,price_blended,available,available_hot,available_cold,available_blended,is_archived');

  if (error) throw error;

  const menuRows = data || [];
  const menuById = new Map(menuRows.map(row => [String(row.id), row]));
  const menuByName = new Map();

  for (const row of menuRows) {
    const key = normalizeMenuLookupName(row.name);
    if (!menuByName.has(key)) menuByName.set(key, []);
    menuByName.get(key).push(row);
  }

  const findUniqueMenuItem = (name, predicate, label) => {
    const matches = (menuByName.get(normalizeMenuLookupName(name)) || []).filter(predicate);
    if (matches.length !== 1) {
      if (matches.length > 1) {
        throw new Error(`We couldn't safely identify ${label} "${name}". Please remove that item and add it again.`);
      }
      throw new Error(`The menu item "${name}" is no longer available. Please review your cart.`);
    }
    return matches[0];
  };

  let changed = false;

  for (const item of cart) {
    if (!item.menuItemId) {
      const matchedBase = findUniqueMenuItem(
        item.name,
        row => row.category !== 'Add On',
        'menu item'
      );
      item.menuItemId = matchedBase.id;
      changed = true;
    }

    const base = menuById.get(String(item.menuItemId));
    if (!base || base.category === 'Add On' || !base.available || base.is_archived) {
      throw new Error(`${item.name || 'A cart item'} is no longer available. Remove it from your cart.`);
    }

    // Older carts stored add-on names but not their database IDs. Resolve
    // those names only when the match is unambiguous.
    const legacyAddonNames = [
      ...(Array.isArray(item.addons) ? item.addons : []),
      ...(item.milk ? [item.milk] : [])
    ].filter(Boolean);
    const resolvedAddonIds = [];

    for (const name of legacyAddonNames) {
      const matchedAddon = findUniqueMenuItem(
        name,
        row => row.category === 'Add On',
        'add-on'
      );
      resolvedAddonIds.push(String(matchedAddon.id));
    }

    const existingAddonIds = Array.isArray(item.addonIds)
      ? item.addonIds.map(String)
      : [];
    const existingAddonsValid = existingAddonIds.every(id => {
      const row = menuById.get(id);
      return row && row.category === 'Add On' && row.available && !row.is_archived;
    });

    let finalAddonIds = existingAddonIds;
    if (!existingAddonsValid || (legacyAddonNames.length && existingAddonIds.length === 0)) {
      finalAddonIds = [...new Set(resolvedAddonIds)];
      changed = true;
    } else if (!Array.isArray(item.addonIds)) {
      finalAddonIds = [];
      changed = true;
    }

    item.addonIds = finalAddonIds;

    let addonsPrice = 0;
    for (const id of finalAddonIds) {
      const addon = menuById.get(String(id));
      if (!addon || !addon.available || addon.is_archived || addon.category !== 'Add On') {
        throw new Error('A selected add-on is no longer available. Please review your cart.');
      }
      const addonPrice = normalizeMenuLookupName(addon.name) === 'fresh milk'
        ? 0
        : [addon.price_cold, addon.price_hot, addon.price_blended]
            .map(Number)
            .find(value => value > 0) || 0;
      addonsPrice += addonPrice;
    }

    const temperature = String(item.temperature || '').toLowerCase();
    let basePrice = temperature === 'hot'
      ? (base.available_hot ? Number(base.price_hot) : 0)
      : temperature === 'blended'
        ? (base.available_blended ? Number(base.price_blended) : 0)
        : temperature === 'cold'
          ? (base.available_cold ? Number(base.price_cold) : 0)
          : 0;

    if (!temperature) {
      basePrice = [
        [base.price_cold, base.available_cold],
        [base.price_hot, base.available_hot],
        [base.price_blended, base.available_blended]
      ].find(([price, available]) => available && Number(price) > 0)?.[0] || 0;
    }

    if (basePrice <= 0) {
      throw new Error(`${item.name} is not available in the selected temperature. Please edit the item.`);
    }

    const currentPrice = Number((basePrice + addonsPrice).toFixed(2));
    if (Math.abs(Number(item.price || 0) - currentPrice) > 0.001) {
      item.price = currentPrice;
      changed = true;
    }
  }

  if (changed) {
    saveCart();
    renderCart();
    updateSummary();
  }

  return changed;
}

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

  if (checkoutSettings.storefront?.status === 'paused') {
    alert(checkoutSettings.storefront.pauseMessage || 'Online ordering is temporarily paused. Please check back soon.');
    return;
  }

  if (!checkoutSettings.orders.enableASAP && !checkoutSettings.orders.enableScheduled) {
    alert('Online ordering is currently unavailable. Please contact the cafe.');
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
        `${pickupDate}T${pickupTime}:00+08:00`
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


  const itemsPayload =
    cart.map(item => ({
      menu_item_id: item.menuItemId || null,
      name: item.name,
      price: Number(item.price || 0),
      quantity: Number(item.quantity || 1),
      options: {
        temperature: item.temperature || null,
        milk: item.milk || null,
        addons: item.addons || [],
        addon_ids: item.addonIds || [],
        notes: item.notes || ''
      }
    }));

  if (checkoutBtn) {

    checkoutBtn.disabled = true;
    checkoutBtn.dataset.originalText =
      checkoutBtn.innerHTML;
    checkoutBtn.innerHTML = 'Placing order...';
  }

  (async () => {

    try {

      const pricingChanged = await refreshCartPricing(client);
      if (pricingChanged) {
        alert('Menu prices or add-on prices have changed. Your cart has been updated. Please review the new total and place your order again.');
        return;
      }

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
      
      // SEND EMAIL RECEIPT
      await sendReceiptEmail({

        order_id:
          orderResult.order_id,

        order_number:
          orderResult.order_number,

        tracking_token:
          orderResult.tracking_token,

        customer_name:
          name,

        customer_email:
          email,

        queue_number:
          orderResult.queue_number,

        total:
          cart.reduce(
            (sum, item) =>
              sum +
              (
                Number(item.price || 0)
                *
                Number(item.quantity || 1)
              ),
            0
          ),

        items:
          itemsPayload

      });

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

    initializeCheckoutSettings().catch(error=>showPickupSettingsMessage(error.message,true));

    renderCart();

    updateCartBadge();
  }
);