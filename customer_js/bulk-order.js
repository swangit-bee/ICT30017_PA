/* Supabase-backed bulk cart and booking request. Normal checkout cart is never modified. */
let bulkCart = [];
const MIN_BULK_QTY = 20;
const BULK_TOKEN_KEY = 'mcoffee_bulk_cart_token';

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

// Copy selected items without changing the regular checkout cart.
function readRegularCart() {
  let regularCart = [];
  try { regularCart = JSON.parse(localStorage.getItem('cart') || '[]'); } catch { regularCart = []; }
  return Array.isArray(regularCart)
    ? regularCart.filter(item => item && typeof item === 'object' && String(item.name || '').trim()).map(item => ({
        name: item.name || '', price: Math.max(0, Number(item.price) || 0),
        quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
        temperature: item.temperature || '', milk: item.milk || '',
        addons: Array.isArray(item.addons) ? item.addons : [],
        notes: item.notes || '', image: item.image || ''
      }))
    : [];
}

function updateBulkImportLabel(message) {
  const button = document.getElementById('bulk-import-cart');
  const note = document.getElementById('bulk-import-note');
  if (button) button.textContent = bulkCart.length ? 'Replace with items from regular cart' : 'Use items from regular cart';
  if (message && note) note.textContent = message;
}

async function importRegularCartToBulk({ automatic = false } = {}) {
  const regularCart = readRegularCart();
  if (automatic && bulkCart.length) {
    updateBulkImportLabel('Your existing bulk order draft has been kept. You can replace its items using the button above.');
    return;
  }
  if (!regularCart.length) {
    if (!automatic) showBulkError('Your regular cart is empty. Add items from the menu first.');
    return;
  }
  if (!automatic && bulkCart.length && !window.confirm('Replace the items in your existing bulk order draft with your regular cart?')) return;

  const previous = bulkCart;
  const button = document.getElementById('bulk-import-cart');
  const submit = document.getElementById('bulk-submit-btn');
  if (button) button.disabled = true;
  if (submit) submit.disabled = true;
  try {
    hideBulkError();
    bulkCart = regularCart;
    await saveBulkCart();
    renderBulkItems();
    updateBulkImportLabel('Items copied from your regular cart. Review your quantities before submitting.');
  } catch (error) {
    bulkCart = previous;
    renderBulkItems();
    if (automatic) throw error;
    console.error(error);
    showBulkError(error.message || 'Unable to save your bulk cart.');
  } finally {
    if (!automatic) {
      if (button) button.disabled = false;
      if (submit) submit.disabled = false;
    }
  }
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
  total.textContent = formatBulkMoney(amount);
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
    const meta = document.createElement('div');
    meta.className = 'bulk-item-meta';
    meta.textContent = [item.temperature, item.milk, ...(item.addons || [])].filter(Boolean).join(' • ') || 'No customization';
    info.append(name, meta);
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
    input.type = 'number'; input.min = '1'; input.value = String(qty);
    input.className = 'bulk-qty-input';
    input.addEventListener('change', async () => {
      bulkCart[index].quantity = Math.max(1, Math.floor(Number(input.value) || 1));
      await persistAndRender();
    });
    const plus = document.createElement('button');
    plus.type = 'button'; plus.className = 'bulk-qty-btn'; plus.textContent = '+';
    plus.addEventListener('click', async () => {
      bulkCart[index].quantity = qty + 1;
      await persistAndRender();
    });
    controls.append(minus, input, plus);
    card.append(img, info, controls);
    container.appendChild(card);
  });
  totalEl.textContent = formatBulkMoney(total);
  updateBulkNavCart();
}

async function persistAndRender() {
  try { hideBulkError(); await saveBulkCart(); renderBulkItems(); }
  catch (error) { console.error(error); showBulkError(error.message || 'Unable to save your bulk cart.'); }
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
  const importButton = document.getElementById('bulk-import-cart');
  const submitButton = document.getElementById('bulk-submit-btn');
  form?.addEventListener('submit', submitBulkOrder);
  importButton?.addEventListener('click', () => importRegularCartToBulk());
  setMinPickupDate();
  updateBulkNavCart();
  if (importButton) importButton.disabled = true;
  if (submitButton) submitButton.disabled = true;
  try {
    await loadBulkCart();
    updateBulkImportLabel();
    const params = new URLSearchParams(window.location.search);
    if (params.get('fromCart') === '1') {
      await importRegularCartToBulk({ automatic: true });
      // Consume the explicit transfer so refreshing cannot re-import removed items.
      params.delete('fromCart');
      const query = params.toString();
      window.history.replaceState(window.history.state, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
    }
    if (importButton) importButton.disabled = false;
    if (submitButton) submitButton.disabled = false;
  } catch (error) {
    console.error(error);
    showBulkError(error.message || 'Unable to load your bulk cart. Please refresh and try again.');
  }
});
