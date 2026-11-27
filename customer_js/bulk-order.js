/* Supabase-backed bulk cart and booking request. Normal checkout cart is never modified. */
let bulkCart = [];
const MIN_BULK_QTY = 30;

let activeBulkOrderStep = 'review';

function getBulkCupCount() {
  return bulkCart.reduce(
    (sum, item) => sum + Math.max(1, Math.floor(Number(item.quantity) || 1)),
    0
  );
}

function updateBulkMinimumProgress() {
  const cups = getBulkCupCount();
  const remaining = Math.max(0, MIN_BULK_QTY - cups);
  const progress = Math.min(100, (cups / MIN_BULK_QTY) * 100);

  const countEl = document.getElementById('bulk-cup-count');
  const statusEl = document.getElementById('bulk-minimum-status');
  const messageEl = document.getElementById('bulk-minimum-message');
  const fillEl = document.getElementById('bulk-progress-fill');
  const trackEl = document.getElementById('bulk-progress-track');
  const continueButton = document.getElementById('bulk-continue-btn');

  if (countEl) countEl.textContent = cups;
  if (fillEl) fillEl.style.width = `${progress}%`;

  if (trackEl) {
    trackEl.setAttribute('aria-valuenow', String(Math.min(cups, MIN_BULK_QTY)));
  }

  if (cups >= MIN_BULK_QTY) {
    if (statusEl) statusEl.textContent = 'Minimum reached';
    if (messageEl) messageEl.textContent = 'Your bulk order meets the minimum. You can continue to pickup scheduling.';
  } else {
    if (statusEl) statusEl.textContent = `${remaining} more ${remaining === 1 ? 'cup' : 'cups'} needed`;
    if (messageEl) messageEl.textContent = `Add ${remaining} more ${remaining === 1 ? 'cup' : 'cups'} to continue to pickup scheduling.`;
  }

  if (continueButton) {
    continueButton.disabled = cups < MIN_BULK_QTY;
  }

  // Do not leave the customer on the scheduling step if the cart drops below 30 cups.
  if (activeBulkOrderStep === 'schedule' && cups < MIN_BULK_QTY) {
    setBulkOrderStep('review');
    showBulkError(`Your bulk order needs at least ${MIN_BULK_QTY} cups. Please add ${remaining} more cups before scheduling.`);
  }
}

function setBulkOrderStep(step, { scroll = true } = {}) {
  const reviewStep = document.getElementById('bulk-review-step');
  const scheduleStep = document.getElementById('bulk-schedule-step');
  const submitButton = document.getElementById('bulk-submit-btn');

  if (!reviewStep || !scheduleStep) return false;

  if (step === 'schedule' && getBulkCupCount() < MIN_BULK_QTY) {
    const remaining = MIN_BULK_QTY - getBulkCupCount();
    showBulkError(`Bulk orders require at least ${MIN_BULK_QTY} cups. Please add ${remaining} more cups first.`);
    return false;
  }

  activeBulkOrderStep = step;
  const showSchedule = step === 'schedule';

  reviewStep.style.display = showSchedule ? 'none' : 'block';
  scheduleStep.style.display = showSchedule ? 'block' : 'none';

  if (submitButton) {
    submitButton.disabled = !showSchedule || getBulkCupCount() < MIN_BULK_QTY;
  }

  hideBulkError();

  if (scroll) {
    const target = showSchedule ? scheduleStep : reviewStep;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  return true;
}

const BULK_TOKEN_KEY = 'mcoffee_bulk_cart_token';

// Keep add-on removal pricing consistent with the normal cart.
const BULK_ADDON_PRICES = {
  'Choco Chip': 2,
  'Choco chip': 2,
  'Coffee Shot': 2.5,
  'Coffee shot': 2.5,
  'Sauce/Syrup': 2,
  'Sauce / syrup': 2,
  'Whipping Cream': 2.5
};


function getBulkClient() {
  if (!window.bulkSupabaseClient) {
    throw new Error('Supabase is not configured on this page.');
  }
  return window.bulkSupabaseClient;
}
function getBulkCartToken() {
  let token = localStorage.getItem(BULK_TOKEN_KEY);
  if (!token) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    token = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(BULK_TOKEN_KEY, token);
  }
  return token;
}

function showBulkError(message) {
  const el = document.getElementById('bulk-error');
  if (!el) return;
  el.textContent = message;
  el.style.display = 'block';
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function hideBulkError() {
  const el = document.getElementById('bulk-error');
  if (el) el.style.display = 'none';
}
function formatBulkMoney(value) { return `RM ${Number(value || 0).toFixed(2)}`; }

async function saveBulkCart() {
  const { data, error } = await getBulkClient().rpc('save_bulk_cart', {
    p_cart_token: getBulkCartToken(),
    p_items: bulkCart.map(item => ({
      name: String(item.name || ''),
      price: Number(item.price) || 0,
      quantity: Number(item.quantity) || 1,
      temperature: item.temperature || '',
      milk: item.milk || '',
      addons: Array.isArray(item.addons) ? item.addons : [],
      notes: item.notes || '',
      image: item.image || ''
    }))
  });
  if (error) throw error;
  if (Array.isArray(data?.items)) bulkCart = data.items;
  updateBulkNavCart();
}

async function loadBulkCart() {
  const client = getBulkClient();
  const token = getBulkCartToken();
  const { data, error } = await client.rpc('get_bulk_cart', { p_cart_token: token });
  if (error) throw error;
  bulkCart = Array.isArray(data) ? data : [];

  renderBulkItems();
}

function updateBulkNavCart() {
  const badge = document.getElementById('bottom-nav-cart-count');
  const total = document.getElementById('bottom-nav-cart-total');
  if (!badge || !total) return;

  // Display the actual Supabase-backed bulk cart, not the regular checkout cart.
  const items = Array.isArray(bulkCart)
    ? bulkCart.filter(item => item && typeof item === 'object')
    : [];
  const quantity = items.reduce((sum, item) => sum + Math.max(1, Number(item.quantity) || 1), 0);
  const amount = items.reduce((sum, item) => sum + Math.max(0, Number(item.price) || 0) * Math.max(1, Number(item.quantity) || 1), 0);
  badge.textContent = quantity;

  updateBulkMinimumProgress();

  const unitLabel = document.getElementById('bottom-nav-cart-unit');
  if (unitLabel) unitLabel.textContent = quantity === 1 ? 'cup' : 'cups';

  total.textContent = formatBulkMoney(amount);
}

function editBulkItem(index) {
  const item = bulkCart[index];
  if (!item) {
    showBulkError('This bulk cart item could not be found. Please refresh and try again.');
    return;
  }

  localStorage.setItem('bulkEditingCartItem', JSON.stringify({
    fromEdit: true,
    index,
    item
  }));

  window.location.assign('menu.html?mode=bulk');
}

async function removeBulkItem(index) {
  const item = bulkCart[index];
  if (!item) return;

  const confirmed = window.confirm(`Remove "${item.name || 'this item'}" from your bulk order?`);
  if (!confirmed) return;

  const previousBulkCart = [...bulkCart];
  bulkCart = bulkCart.filter((_, itemIndex) => itemIndex !== index);

  try {
    hideBulkError();
    await saveBulkCart();
    renderBulkItems();
  } catch (error) {
    bulkCart = previousBulkCart;
    renderBulkItems();
    console.error('[Bulk Cart] Failed to remove item:', error);
    showBulkError(error.message || 'Unable to remove this item. Please try again.');
  }
}

function removeBulkAddon(index, addonName) {
  const item = bulkCart[index];

  if (!item || !Array.isArray(item.addons) || !item.addons.includes(addonName)) {
    return;
  }

  const addonPrice = BULK_ADDON_PRICES[addonName] || 0;
  const previousBulkCart = bulkCart.map(cartItem => ({
    ...cartItem,
    addons: Array.isArray(cartItem.addons) ? [...cartItem.addons] : []
  }));

  item.addons = item.addons.filter(name => name !== addonName);
  item.price = Math.max(0, (Number(item.price) || 0) - addonPrice);

  persistAndRender(previousBulkCart);
}

function renderBulkItems() {
  const container = document.getElementById('bulk-items');
  const emptyBox = document.getElementById('bulk-empty');
  const totalEl = document.getElementById('bulk-total-amount');
  if (!container || !emptyBox || !totalEl) return;
  container.replaceChildren();
  if (!bulkCart.length) {
    emptyBox.style.display = 'block';
    totalEl.textContent = formatBulkMoney(0);
    updateBulkNavCart();
    return;
  }
  emptyBox.style.display = 'none';
  let total = 0;
  bulkCart.forEach((item, index) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const price = Math.max(0, Number(item.price) || 0);
    total += qty * price;
    const card = document.createElement('div');
    card.className = 'bulk-item';
    const img = document.createElement('img');
    img.className = 'bulk-item-img';
    img.src = item.image || '';
    img.alt = item.name || 'Item';
    img.onerror = () => { img.style.display = 'none'; };
    const info = document.createElement('div');
    info.className = 'bulk-item-info';
    const name = document.createElement('div');
    name.className = 'bulk-item-name';
    name.textContent = item.name || 'Item';

    // item.price is the canonical per-cup price returned by save_bulk_cart.
    // Show it beneath the drink name, matching the regular cart item layout.
    const priceLabel = document.createElement('div');
    priceLabel.className = 'bulk-item-price';
    priceLabel.textContent = formatBulkMoney(price);

    const tags = document.createElement('div');
    tags.className = 'bulk-item-tags';

    [item.temperature, item.milk].filter(Boolean).forEach(option => {
      const tag = document.createElement('span');
      tag.className = 'bulk-item-tag';
      tag.textContent = option;
      tags.appendChild(tag);
    });

    (Array.isArray(item.addons) ? item.addons : []).forEach(addonName => {
      const tag = document.createElement('span');
      tag.className = 'bulk-item-tag';

      const label = document.createElement('span');
      label.textContent = addonName;

      const removeAddonButton = document.createElement('button');
      removeAddonButton.type = 'button';
      removeAddonButton.className = 'bulk-item-tag-remove';
      removeAddonButton.setAttribute('aria-label', `Remove ${addonName} from ${item.name || 'this item'}`);
      removeAddonButton.innerHTML = '<i class="ph ph-x" aria-hidden="true"></i>';
      removeAddonButton.addEventListener('click', () => removeBulkAddon(index, addonName));

      tag.append(label, removeAddonButton);
      tags.appendChild(tag);
    });

    if (!tags.children.length) {
      const noOptions = document.createElement('span');
      noOptions.className = 'bulk-item-meta';
      noOptions.textContent = 'No customization';
      tags.appendChild(noOptions);
    }

    const actions = document.createElement('div');
    actions.className = 'bulk-item-actions';

    const editButton = document.createElement('button');
    editButton.type = 'button';
    editButton.className = 'bulk-item-action-btn';
    editButton.setAttribute('aria-label', `Edit ${item.name || 'bulk order item'}`);
    editButton.innerHTML = '<i class="ph ph-pencil-simple" aria-hidden="true"></i><span>Edit</span>';
    editButton.addEventListener('click', () => editBulkItem(index));

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'bulk-item-action-btn bulk-item-action-remove';
    removeButton.setAttribute('aria-label', `Remove ${item.name || 'bulk order item'}`);
    removeButton.innerHTML = '<i class="ph ph-trash" aria-hidden="true"></i><span>Remove</span>';
    removeButton.addEventListener('click', () => removeBulkItem(index));

    actions.append(editButton, removeButton);
    info.append(name, priceLabel, tags);
    const controls = document.createElement('div');
    controls.className = 'bulk-item-qty';
    const minus = document.createElement('button');
    minus.type = 'button'; minus.className = 'bulk-qty-btn'; minus.textContent = '−';
    minus.addEventListener('click', async () => {
      if (qty <= 1) bulkCart.splice(index, 1);
      else bulkCart[index].quantity = qty - 1;
      await persistAndRender();
    });
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.step = '1';
    input.inputMode = 'numeric';
    input.value = String(qty);
    input.className = 'bulk-qty-input';
    input.setAttribute('aria-label', `Quantity for ${item.name || 'bulk order item'}`);
    input.addEventListener('change', async () => {
      const nextQuantity = Number(input.value);
      if (!Number.isSafeInteger(nextQuantity) || nextQuantity < 1) {
        input.value = String(qty);
        return;
      }
      bulkCart[index].quantity = nextQuantity;
      await persistAndRender();
    });
    const plus = document.createElement('button');
    plus.type = 'button'; plus.className = 'bulk-qty-btn'; plus.textContent = '+';
    plus.addEventListener('click', async () => {
      bulkCart[index].quantity = qty + 1;
      await persistAndRender();
    });
    controls.append(minus, input, plus);

    const itemTotal = document.createElement('div');
    itemTotal.className = 'bulk-item-total';
    itemTotal.textContent = formatBulkMoney(qty * price);

    const right = document.createElement('div');
    right.className = 'bulk-item-right';
    right.append(controls, itemTotal, actions);

    card.append(img, info, right);
    container.appendChild(card);
  });
  totalEl.textContent = formatBulkMoney(total);
  updateBulkNavCart();
}

async function persistAndRender(previousBulkCart = null) {
  try {
    hideBulkError();
    await saveBulkCart();
    renderBulkItems();
  } catch (error) {
    if (Array.isArray(previousBulkCart)) {
      bulkCart = previousBulkCart;
      renderBulkItems();
    }
    console.error(error);
    showBulkError(error.message || 'Unable to save your bulk cart.');
  }
}

function validateBulkForm(payload) {
  if (!payload.customer_name) return 'Please enter your full name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.customer_email)) return 'Please enter a valid email address.';
  if (!/^[0-9]{9,12}$/.test(payload.customer_phone)) return 'Please enter a valid phone number (9–12 digits).';
  if (!payload.pickup_date || !payload.pickup_time) return 'Please choose a pickup date and time.';
  if (!bulkCart.length) return 'Please add at least one item to your bulk order.';
  const cups = bulkCart.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  if (cups < MIN_BULK_QTY) return `Bulk orders require a minimum of ${MIN_BULK_QTY} cups. You currently have ${cups} cups.`;
  const [y,m,d] = payload.pickup_date.split('-').map(Number);
  const selected = new Date(y, m - 1, d);
  const minDate = new Date(); minDate.setHours(0,0,0,0); minDate.setDate(minDate.getDate() + 7);
  if (selected < minDate) return 'Bulk order pickup date must be at least 1 week (7 days) in advance.';
  return null;
}

async function submitBulkOrder(event) {
  event.preventDefault();
  hideBulkError();

  if (activeBulkOrderStep !== 'schedule') {
    showBulkError('Please review your bulk order and continue to pickup scheduling first.');
    return;
  }

  const cupCount = getBulkCupCount();
  if (cupCount < MIN_BULK_QTY) {
    setBulkOrderStep('review');
    showBulkError(`Bulk orders require at least ${MIN_BULK_QTY} cups. You currently have ${cupCount} cups.`);
    return;
  }
  const btn = document.getElementById('bulk-submit-btn');
  const payload = {
    customer_name: document.getElementById('bulk-name')?.value.trim() || '',
    customer_email: document.getElementById('bulk-email')?.value.trim() || '',
    customer_phone: document.getElementById('bulk-phone')?.value.trim() || '',
    pickup_date: document.getElementById('bulk-date')?.value || '',
    pickup_time: document.getElementById('bulk-time')?.value || ''
  };
  const validationError = validateBulkForm(payload);
  if (validationError) return showBulkError(validationError);
  if (btn) { btn.disabled = true; btn.textContent = 'Submitting...'; }
  try {
    const { data, error } = await getBulkClient().rpc('submit_bulk_order', {
      p_cart_token: getBulkCartToken(),
      p_customer_name: payload.customer_name,
      p_customer_email: payload.customer_email,
      p_customer_phone: payload.customer_phone,
      p_pickup_date: payload.pickup_date,
      p_pickup_time: payload.pickup_time
    });
    if (error) throw error;
    const result = Array.isArray(data) ? data[0] : data;
    if (!result?.request_number || !result?.tracking_token) throw new Error('The request was not returned by the server.');
    const refEl = document.getElementById('bulk-ref-number');
    if (refEl) refEl.textContent = result.request_number;
    const trackBtn = document.getElementById('bulk-track-btn');
    if (trackBtn) trackBtn.href = `bulk-status.html?ref=${encodeURIComponent(result.request_number)}&token=${encodeURIComponent(result.tracking_token)}`;
    // The booking was accepted; reset the page state without treating the
    // now-cleared cart as a failed 30-cup minimum check.
    activeBulkOrderStep = 'review';
    const reviewStep = document.getElementById('bulk-review-step');
    const scheduleStep = document.getElementById('bulk-schedule-step');
    if (reviewStep) reviewStep.style.display = 'block';
    if (scheduleStep) scheduleStep.style.display = 'none';

    bulkCart = [];
    renderBulkItems();
    document.getElementById('bulk-success-modal')?.classList.add('open');
  } catch (error) {
    console.error('Bulk submission failed:', error);
    showBulkError(error.message || 'Unable to submit your bulk order. Please try again.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Submit Booking Request'; }
  }
}

function setMinPickupDate() {
  const dateEl = document.getElementById('bulk-date');
  if (!dateEl) return;
  const min = new Date(); min.setHours(0,0,0,0); min.setDate(min.getDate()+7);
  dateEl.min = `${min.getFullYear()}-${String(min.getMonth()+1).padStart(2,'0')}-${String(min.getDate()).padStart(2,'0')}`;
}

document.addEventListener('DOMContentLoaded', async () => {
  const form = document.getElementById('bulk-order-form');
  const continueButton = document.getElementById('bulk-continue-btn');
  const backButton = document.getElementById('bulk-back-to-review');
  const submitButton = document.getElementById('bulk-submit-btn');

  form?.addEventListener('submit', submitBulkOrder);
  continueButton?.addEventListener('click', () => setBulkOrderStep('schedule'));
  backButton?.addEventListener('click', () => setBulkOrderStep('review'));

  setMinPickupDate();
  setBulkOrderStep('review', { scroll: false });
  updateBulkNavCart();

  if (continueButton) continueButton.disabled = true;
  if (submitButton) submitButton.disabled = true;

  try {
    await loadBulkCart();
    updateBulkMinimumProgress();
  } catch (error) {
    console.error(error);
    showBulkError(error.message || 'Unable to load your bulk cart. Please refresh and try again.');
  }
});
