/* =========================================================
   CART STORAGE
========================================================= */

let cartRaw = JSON.parse(localStorage.getItem('cart')) || [];

// Sanitize cart stored in localStorage — keep only plain objects
let cart = Array.isArray(cartRaw)
  ? cartRaw.filter(i => i && typeof i === 'object')
  : [];

// Persist sanitized cart back to localStorage (fixes older malformed data)
localStorage.setItem('cart', JSON.stringify(cart));

/* =========================================================
   ORDER MODE + SEPARATE BULK CART
========================================================= */

const MENU_ORDER_MODE =
  new URLSearchParams(window.location.search).get('mode') === 'bulk'
    ? 'bulk'
    : 'normal';

window.MCoffeeOrderMode = MENU_ORDER_MODE;

// Apply Bulk Orders hero state as soon as this bottom-of-page script runs.
// This prevents the normal menu image/copy flashing before DOMContentLoaded.
if (MENU_ORDER_MODE === 'bulk') {
  document.body.classList.add(
    'bulk-order-mode',
    'bulk-order-banner-first-slide'
  );
}

window.MCoffeeActiveCartCount =
  MENU_ORDER_MODE === 'bulk' ? 0 : null;

let menuBulkCart = [];
let menuBulkCartReady = MENU_ORDER_MODE !== 'bulk';

const MENU_BULK_CART_TOKEN_KEY = 'mcoffee_bulk_cart_token';

function getMenuBulkCartClient() {
  if (!window.bulkSupabaseClient) {
    throw new Error('Bulk ordering is temporarily unavailable. Please refresh and try again.');
  }
  return window.bulkSupabaseClient;
}

function getMenuBulkCartToken() {
  let token = localStorage.getItem(MENU_BULK_CART_TOKEN_KEY);

  if (!token) {
    const bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    token = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(MENU_BULK_CART_TOKEN_KEY, token);
  }

  return token;
}

async function loadMenuBulkCart() {
  const { data, error } = await getMenuBulkCartClient().rpc('get_bulk_cart', {
    p_cart_token: getMenuBulkCartToken()
  });

  if (error) throw error;

  menuBulkCart = Array.isArray(data) ? data : [];
  menuBulkCartReady = true;
  updateFloatingCart();
}

async function saveMenuBulkCart() {
  const { data, error } = await getMenuBulkCartClient().rpc('save_bulk_cart', {
    p_cart_token: getMenuBulkCartToken(),
    p_items: menuBulkCart.map(item => ({
      name: String(item.name || ''),
      price: Number(item.price) || 0,
      quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
      temperature: item.temperature || '',
      milk: item.milk || '',
      addons: Array.isArray(item.addons) ? item.addons : [],
      notes: item.notes || '',
      image: item.image || ''
    }))
  });

  if (error) throw error;

  if (Array.isArray(data?.items)) {
    menuBulkCart = data.items;
  }

  updateFloatingCart();
}

function showMenuCartToast(message) {
  const toast = document.getElementById('cart-toast');
  if (!toast) return;

  const messageElement = toast.querySelector('span');
  if (messageElement) messageElement.textContent = message;

  toast.classList.add('show');

  window.setTimeout(() => {
    toast.classList.remove('show');
    if (messageElement) messageElement.textContent = 'Item added to cart!';
  }, 2500);
}


/* =========================================================
   MODAL STATE
========================================================= */

let modalHotPrice = 0;
let modalColdPrice = 0;
let modalBlendedPrice = 0;

let selectedTemp = 'hot';

let modalMilkPrice = 0;
let modalAddonPrice = 0;

let modalQty = 1;


let selectedAddons = [];

let hasTemperatureOption = true;


/* =========================================================
   SUPABASE MENU RENDERER
========================================================= */

const MENU_CATEGORY_ORDER = ['Coffee','Non-Coffee','Tea','Ice Blended','Smoothies','Special'];
const MENU_MULTI_PRICE_CATEGORIES = new Set(['coffee','noncoffee','tea']);
const MENU_MILK_CATEGORIES = new Set(['coffee','noncoffee','tea','iceblended','smoothies']);
let menuItems = [];
let menuCategories = [];
let lastRenderedHTML = '';
let addonsInitialized = false;
let milkOptionsInitialized = false;
let addOnItems = [];
let menuLoaded = false;
let menuRealtimeChannel = null;
let menuCategoryRealtimeChannel = null;
let menuRenderTimeout = null;
let supabaseClient = null;
let selectedMenuItemId = null;
let activeCategory = 'all';
let searchQuery = '';

function normalizeCategory(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
function escapeHtml(value) {
  return String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function isUrlLike(value) {
  const text=String(value||''); return /^https?:\/\//i.test(text)||text.startsWith('data:image');
}
function toNumber(value) { const number=Number(value); return Number.isFinite(number)?number:null; }
function normalizeMenuItem(item) {
  const normalized={...item};
  if(normalized.image_url&&!normalized.imageUrl)normalized.imageUrl=normalized.image_url;
  if(normalized.price_hot!=null&&normalized.priceHot==null)normalized.priceHot=toNumber(normalized.price_hot);
  if(normalized.price_cold!=null&&normalized.priceCold==null)normalized.priceCold=toNumber(normalized.price_cold);
  if(normalized.price_blended!=null&&normalized.priceBlended==null)normalized.priceBlended=toNumber(normalized.price_blended);
  if(normalized.price!=null)normalized.price=toNumber(normalized.price);
  const boolValue=(value,fallback=true)=>value==null?fallback:(value===true||value==='true'||value===1||value==='1');
  normalized.available=boolValue(normalized.available,true);
  normalized.availableHot=boolValue(normalized.available_hot??normalized.availableHot,Number(normalized.priceHot)>0);
  normalized.availableCold=boolValue(normalized.available_cold??normalized.availableCold,Number(normalized.priceCold)>0);
  normalized.availableBlended=boolValue(normalized.available_blended??normalized.availableBlended,Number(normalized.priceBlended)>0);
  normalized.isArchived=boolValue(normalized.is_archived??normalized.isArchived,false);
  delete normalized.image_url; delete normalized.price_hot; delete normalized.price_cold; delete normalized.price_blended;
  return normalized;
}
function normalizeMenuCollection(data){const list=Array.isArray(data)?data:Object.values(data||{});return list.map(normalizeMenuItem);}
function getCategoryKey(category){return normalizeCategory(category);}
function getDisplayCategories(items) {
  const activeCategoryNames = new Set(
    menuCategories.filter(category => category.is_active !== false).map(category => category.name)
  );
  const categories = [...new Set(
    items
      .filter(item => !item.isArchived && !item.is_archived)
      .filter(item => String(item.category || '').toLowerCase() !== 'add on')
      .filter(item => activeCategoryNames.size === 0 || activeCategoryNames.has(item.category))
      .map(item => item.category)
      .filter(Boolean)
  )];
  const ordered = MENU_CATEGORY_ORDER.filter(category => categories.includes(category));
  const extras = categories
    .filter(category => !MENU_CATEGORY_ORDER.includes(category))
    .sort((a, b) => a.localeCompare(b));
  return [...ordered, ...extras];
}

function getVisibleMenuItems(){
  const keyword=searchQuery.trim().toLowerCase();
  return menuItems.filter(item=>{
    if(item.isArchived||item.is_archived||String(item.category || '').toLowerCase()==='add on')return false;
    const categoryOk=activeCategory==='all'||getCategoryKey(item.category)===activeCategory;
    const textOk=!keyword||[item.name,item.category,item.description].some(value=>String(value||'').toLowerCase().includes(keyword));
    return categoryOk&&textOk;
  });
}
function isVariantAvailable(item,variant){
  if(!item||item.available!==true||item.isArchived||item.is_archived)return false;
  const priceKey=variant==='hot'?'priceHot':variant==='cold'?'priceCold':'priceBlended';
  const flagKey=variant==='hot'?'availableHot':variant==='cold'?'availableCold':'availableBlended';
  return item[flagKey]===true&&Number(item[priceKey])>0;
}
function getItemPriceValues(item){
  return ['hot','cold','blended'].map(variant=>isVariantAvailable(item,variant)?Number(item[variant==='hot'?'priceHot':variant==='cold'?'priceCold':'priceBlended']):null).filter(value=>value!==null);
}
function formatPriceRange(item){
  const values=getItemPriceValues(item);
  if(!values.length)return 'Unavailable';
  const min=Math.min(...values),max=Math.max(...values);
  return min===max?'RM '+min.toFixed(2):'From RM '+min.toFixed(2);
}
function getCardPriceAttributes(item){
  const attributes=[];
  for(const variant of ['hot','cold','blended']){
    if(isVariantAvailable(item,variant)){
      const key=variant==='hot'?'priceHot':variant==='cold'?'priceCold':'priceBlended';
      attributes.push('data-'+variant+'="'+Number(item[key]).toFixed(2)+'"');
    }
    attributes.push('data-available-'+variant+'="'+isVariantAvailable(item,variant)+'"');
  }
  if(MENU_MILK_CATEGORIES.has(getCategoryKey(item.category)))attributes.push('data-milk="true"');
  return attributes.join(' ');
}
function getCardAvailabilityAttributes(item){
  const available=item.available&&['hot','cold','blended'].some(variant=>isVariantAvailable(item,variant));
  return available?'data-available="true"':'data-available="false" aria-disabled="true"';
}
function getCardImageMarkup(item){
  const image=item.imageUrl||item.image||'';
  return isUrlLike(image)?'<img src="'+escapeHtml(image)+'" alt="'+escapeHtml(item.name)+'" loading="lazy">':'<span>☕</span>';
}
function buildDrinkCard(item){
  const available=item.available&&['hot','cold','blended'].some(variant=>isVariantAvailable(item,variant));
  const label=item.category||'Uncategorized';
  return '<article class="drink-card'+(available?'':' unavailable')+'" data-menu-id="'+escapeHtml(item.id||'')+'" '+getCardAvailabilityAttributes(item)+'>'+
   '<div class="drink-image-container">'+getCardImageMarkup(item)+'</div>'+
   '<div class="drink-info"><span class="drink-category">'+escapeHtml(label)+'</span><h3 class="drink-name">'+escapeHtml(item.name)+'</h3>'+
   '<div class="drink-footer"><span class="drink-price">'+formatPriceRange(item)+'</span>'+
   '<button class="btn-icon" type="button" '+getCardAvailabilityAttributes(item)+' '+getCardPriceAttributes(item)+' aria-label="Customize '+escapeHtml(item.name)+'"><i class="ph ph-plus"></i></button></div></div></article>';
}
function getVisibleMenuItems() {
  const keyword = searchQuery.trim().toLowerCase();

  return menuItems.filter(item => {
    if (item.isArchived || item.is_archived) return false;
    const matchesCategory =
      activeCategory === 'all'
      || getCategoryKey(item.category) === activeCategory;

    const matchesSearch =
      !keyword
      || String(item.name || '').toLowerCase().includes(keyword)
      || String(item.category || '').toLowerCase().includes(keyword)
      || String(item.description || '').toLowerCase().includes(keyword);

    return matchesCategory && matchesSearch;
  });
}

function isVariantAvailable(item, variant) {
  if (!item || item.available === false || item.isArchived || item.is_archived) return false;
  const priceKey = variant === 'hot' ? 'priceHot' : variant === 'cold' ? 'priceCold' : 'priceBlended';
  const flagKey = variant === 'hot' ? 'availableHot' : variant === 'cold' ? 'availableCold' : 'availableBlended';
  return item[flagKey] !== false && Number(item[priceKey]) > 0;
}

function getItemPriceValues(item) {
  const prices = [
    isVariantAvailable(item, 'hot') ? toNumber(item.priceHot) : null,
    isVariantAvailable(item, 'cold') ? toNumber(item.priceCold) : null,
    isVariantAvailable(item, 'blended') ? toNumber(item.priceBlended) : null
  ].filter(value => value != null && value > 0);

  if (!prices.length && item.price != null) {
    const fallback = toNumber(item.price);

    if (fallback != null && fallback > 0) {
      prices.push(fallback);
    }
  }

  return prices;
}

function getItemPriceLabel(item) {
  const prices = getItemPriceValues(item);

  if (!prices.length) {
    return 'RM 0.00';
  }

  if (prices.length > 1) {
    return `From RM ${Math.min(...prices).toFixed(2)}`;
  }

  return `RM ${prices[0].toFixed(2)}`;
}

function getCardPriceAttributes(item) {
  const prices = getItemPriceValues(item);
  const categoryKey = getCategoryKey(item.category);
  const attributes = [];

  if (prices.length === 1 || !MENU_MULTI_PRICE_CATEGORIES.has(categoryKey)) {
    if (prices[0] != null) {
      attributes.push(`data-fixed="${prices[0].toFixed(2)}"`);
    }
  }

  const hot = isVariantAvailable(item, 'hot') ? toNumber(item.priceHot) : null;
  const cold = isVariantAvailable(item, 'cold') ? toNumber(item.priceCold) : null;
  const blended = isVariantAvailable(item, 'blended') ? toNumber(item.priceBlended) : null;
  if (hot != null) attributes.push(`data-hot="${hot.toFixed(2)}"`);
  if (cold != null) attributes.push(`data-cold="${cold.toFixed(2)}"`);
  if (blended != null) attributes.push(`data-blended="${blended.toFixed(2)}"`);
  attributes.push(`data-available-hot="${hot != null}"`, `data-available-cold="${cold != null}"`, `data-available-blended="${blended != null}"`);

  if (MENU_MILK_CATEGORIES.has(categoryKey)) {
    attributes.push('data-milk="true"');
  }

  if (categoryKey === 'newdrinks' || categoryKey === 'special') {
    attributes.push('data-optional-milk="true"');
  }

  return attributes.join(' ');
}

function getCardAvailabilityAttributes(item) {
  const hasAvailableVariant = ['hot','cold','blended'].some(variant => isVariantAvailable(item, variant));
  return item.available === false || !hasAvailableVariant
    ? 'data-available="false" aria-disabled="true"'
    : 'data-available="true"';
}

function getCardImageMarkup(item) {
  const imageValue = item.imageUrl || item.image || '';

  if (isUrlLike(imageValue)) {
    return `
      <img
        src="${escapeHtml(imageValue)}"
        alt="${escapeHtml(item.name || 'Drink')}"
      >
    `;
  }

  const fallback = imageValue ? String(imageValue) : '☕';

  return `
    <span class="drink-fallback" aria-hidden="true">
      ${escapeHtml(fallback)}
    </span>
  `;
}

function buildDrinkCard(item) {
  const isAvailable = item.available !== false && ['hot','cold','blended'].some(variant => isVariantAvailable(item, variant));
  const categoryLabel = item.category || 'Uncategorized';

  return `
    <div
  class="drink-card${isAvailable ? '' : ' unavailable'}"
  data-menu-id="${escapeHtml(item.id || '')}"
  ${getCardAvailabilityAttributes(item)}
>
      <div class="drink-image-container">
        ${getCardImageMarkup(item)}
      </div>

      <div class="drink-info">
        <span class="drink-category">
          ${escapeHtml(categoryLabel)}
        </span>

        <h3 class="drink-name">
          ${escapeHtml(item.name || 'Untitled Drink')}
        </h3>

        <div class="drink-footer">
          <span class="drink-price">
            ${escapeHtml(getItemPriceLabel(item))}
          </span>

          <button
            class="btn-icon"
            ${getCardPriceAttributes(item)}
            title="${isAvailable ? 'Add drink' : 'Sold out'}"
            ${isAvailable ? '' : 'disabled'}
            ${isAvailable ? '' : 'style="opacity:0.55;cursor:not-allowed;"'}
          >
            <i class="ph ${isAvailable ? 'ph-plus' : 'ph-x'}"></i>
          </button>
        </div>
      </div>
    </div>
  `;
}

function buildCategoryButtons(categories) {
  const categoryButtons = ['all', ...categories.map(category => getCategoryKey(category))];
  const categoryLabels = new Map([
    ['all', 'All'],
    ...categories.map(category => [getCategoryKey(category), category])
  ]);

  return categoryButtons.map(categoryKey => `
    <button
      class="category-btn${categoryKey === activeCategory ? ' active' : ''}"
      data-category="${categoryKey}"
      type="button"
    >
      ${escapeHtml(categoryLabels.get(categoryKey) || categoryKey)}
    </button>
  `).join('');
}

function buildCategoryButtons(categories) {
  return '<button class="category-btn '+(activeCategory==='all'?'active':'')+'" data-category="all">All</button>'+
    categories.map(category=>'<button class="category-btn '+(getCategoryKey(category)===activeCategory?'active':'')+'" data-category="'+getCategoryKey(category)+'">'+escapeHtml(category)+'</button>').join('');
}
function renderMenuPage() {
  if(!menuLoaded)return;
  const categoryList=document.querySelector('.category-list');
  const contentWrapper=document.querySelector('.menu-content-wrapper');
  const noResults=document.getElementById('no-results');
  if(!categoryList||!contentWrapper)return;
  const displayCategories=getDisplayCategories(menuItems);
  if(activeCategory!=='all'&&!displayCategories.some(category=>getCategoryKey(category)===activeCategory))activeCategory='all';
  categoryList.innerHTML=buildCategoryButtons(displayCategories);
  categoryList.querySelectorAll('.category-btn').forEach(button=>button.addEventListener('click',()=>{
    activeCategory=button.dataset.category||'all';
    renderMenuPage();
    if(activeCategory!=='all'){
      const target=document.getElementById(activeCategory);
      if(target)target.scrollIntoView({behavior:'smooth',block:'start'});
    }
  }));
  const visibleItems=getVisibleMenuItems();
  if(!visibleItems.length){
    contentWrapper.innerHTML='';
    if(noResults)noResults.classList.add('show');
    return;
  }
  if(noResults)noResults.classList.remove('show');
  const sections=displayCategories.map(category=>{
    const entries=visibleItems.filter(item=>item.category===category);
    if(!entries.length)return '';
    return '<section class="menu-section" id="'+getCategoryKey(category)+'"><div class="section-heading"><h2>'+escapeHtml(category)+'</h2></div><div class="drinks-grid mb-4">'+entries.map(buildDrinkCard).join('')+'</div></section>';
  }).join('');
  if(lastRenderedHTML===sections)return;
  lastRenderedHTML=sections;
  requestAnimationFrame(()=>{contentWrapper.innerHTML=sections;});
}
let searchTimeout;

function bindMenuControls() {

  const searchInput =
    document.getElementById(
      'menu-search'
    );

  if (
    searchInput &&
    !searchInput.dataset.bound
  ) {

    searchInput.addEventListener(
      'input',
      event => {

        clearTimeout(searchTimeout);

        searchTimeout =
          setTimeout(() => {

            searchQuery =
              event.target.value || '';

            renderMenuPage();

          }, 250);

      }
    );

    searchInput.dataset.bound =
      'true';
  }
}

function initializeSupabaseClient() {
  if (supabaseClient || typeof window.supabase === 'undefined') {
    return supabaseClient;
  }

  if (typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_ANON_KEY === 'undefined') {
    console.warn('[Menu] Supabase configuration is missing.');
    return null;
  }

  const supabaseLib = window.supabase;
  supabaseClient = supabaseLib.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  );

  window.supabaseClient = supabaseClient;
  window.supabase = supabaseClient;

  return supabaseClient;
}

async function loadMenuCategoriesFromSupabase() {
  if(!supabaseClient)return;
  const {data,error}=await supabaseClient.from('menu_categories')
    .select('name,is_active,display_order')
    .eq('is_active',true)
    .order('display_order',{ascending:true})
    .order('name',{ascending:true});
  if(error)throw error;
  menuCategories=Array.isArray(data)?data:[];
}
async function loadMenuItemsFromSupabase() {
  if(!supabaseClient)return;
  const [{data,error},{data:categoryData,error:categoryError}]=await Promise.all([
    supabaseClient.from('menu').select('*').order('category',{ascending:true}).order('name',{ascending:true}),
    supabaseClient.from('menu_categories').select('name,is_active,display_order').eq('is_active',true).order('display_order').order('name')
  ]);
  if(error)throw error;
  if(categoryError)throw categoryError;
  menuCategories=Array.isArray(categoryData)?categoryData:[];
  const normalized=normalizeMenuCollection(data);
  menuItems=normalized.filter(item=>String(item.category || '').toLowerCase()!=='add on'&&!item.isArchived);
  addOnItems=normalized.filter(item=>item.category==='Add On'&&!item.isArchived&&item.available===true);
  menuLoaded=true;
  addonsInitialized=false;
  milkOptionsInitialized=false;
  bindMenuControls();
  renderMenuPage();
}
function subscribeToMenuChanges() {
  if(!supabaseClient)return;
  if(menuRealtimeChannel)supabaseClient.removeChannel(menuRealtimeChannel);
  if(menuCategoryRealtimeChannel)supabaseClient.removeChannel(menuCategoryRealtimeChannel);
  const refresh=()=>{
    clearTimeout(menuRenderTimeout);
    menuRenderTimeout=setTimeout(()=>loadMenuItemsFromSupabase().catch(error=>console.error('[Menu] Refresh failed:',error)),250);
  };
  menuRealtimeChannel=supabaseClient.channel('customer-menu-live-updates')
    .on('postgres_changes',{event:'*',schema:'public',table:'menu'},refresh).subscribe();
  menuCategoryRealtimeChannel=supabaseClient.channel('customer-menu-categories-live')
    .on('postgres_changes',{event:'*',schema:'public',table:'menu_categories'},refresh).subscribe();
}
async function initializeMenuPage() {

  initializeSupabaseClient();

  if (MENU_ORDER_MODE === 'bulk') {
    try {
      await loadMenuBulkCart();
    } catch (error) {
      menuBulkCartReady = false;
      console.error('[Bulk Menu] Failed to load the existing bulk cart:', error);
      showMenuCartToast('Bulk cart is unavailable. Please refresh and try again.');
    }
  }

  if (!supabaseClient) {
    console.warn('[Menu] Supabase client is unavailable. Falling back to static menu HTML.');
    return;
  }

  try {

    await loadMenuItemsFromSupabase();

requestAnimationFrame(() => {

  loadEditingCartItem();

});

subscribeToMenuChanges();

  } catch (error) {

    console.error(
      '[Menu] Failed to load menu from Supabase:',
      error
    );

  }
}

function applyMenuHeroOrderMode() {
  if (MENU_ORDER_MODE !== 'bulk') return;

  document.body.classList.add('bulk-order-mode');

  const tag = document.getElementById('menu-hero-tag');
  const title = document.getElementById('menu-hero-title');
  const description = document.getElementById('menu-hero-description');

  if (tag) {
    tag.textContent = 'BULK ORDERS · 30 CUPS OR MORE';
  }

  if (title) {
    title.textContent = 'Coffee for Everyone';
  }

  if (description) {
    description.textContent =
      'Ordering for a group, event or gathering? Choose your favourite drinks and schedule a pickup time that works for you.';
  }
}

document.addEventListener('DOMContentLoaded', () => {

  applyMenuHeroOrderMode();

  /* MENU / SUPABASE */

  initializeMenuPage();


  /* Keep all five existing carousel slides active in both order modes. */
  initializeHeroCarousel();

});

/* =========================================================
   MENU EVENT DELEGATION
========================================================= */

document.addEventListener(
  'click',
  event => {

    const button =
      event.target.closest('.btn-icon');

    if (button) {

      event.stopPropagation();

      openDrinkModal({
        target: button
      });

      return;
    }

    const card =
      event.target.closest('.drink-card');

    if (card) {

      openDrinkModal({
        target: card
      });
    }
  }
);




/* =========================================================
   OPEN MODAL
========================================================= */

window.openDrinkModal = function(event) {

  const card =
    event.target.closest('.drink-card');

  if (!card) return;

  if (card.dataset.available === 'false') return;
  const selectedItem = menuItems.find(item => String(item.id) === String(card.dataset.menuId));
  if (!selectedItem || selectedItem.isArchived || selectedItem.available === false) return;
  selectedMenuItemId = card.dataset.menuId || null;

  const btn =
    card.querySelector('.btn-icon');

  if (!btn) return;

  /* RESET */

  selectedTemp = 'cold';

  modalMilkPrice = 0;

  modalAddonPrice = 0;

  modalQty = 1;

  selectedMilk = '';

  selectedAddons = [];

  /* PRICES */

 modalHotPrice =
  parseFloat(btn.dataset.hot);

modalColdPrice =
  parseFloat(btn.dataset.cold);

modalBlendedPrice =
  parseFloat(btn.dataset.blended);

const fixedPrice =
  parseFloat(btn.dataset.fixed);

const hasMilkOption =
  btn.dataset.milk === 'true';

const optionalMilk =
  btn.dataset.optionalMilk === 'true';
  
  const variantAvailability = {
    hot: btn.dataset.availableHot === 'true',
    cold: btn.dataset.availableCold === 'true',
    blended: btn.dataset.availableBlended === 'true'
  };

  /* FALLBACKS */



/* FIXED PRICE DRINKS */

if (!isNaN(fixedPrice)) {

  modalColdPrice = fixedPrice;

  selectedTemp = 'cold';
}

/* SINGLE BLENDED DRINKS */

if (
  (isNaN(modalHotPrice) || modalHotPrice <= 0)
  &&
  (isNaN(modalColdPrice) || modalColdPrice <= 0)
  &&
  (variantAvailability.blended && !isNaN(modalBlendedPrice) && modalBlendedPrice > 0)
) {

  selectedTemp = 'blended';
}

/* TEMPERATURE */

hasTemperatureOption =
  (
    (variantAvailability.hot && !isNaN(modalHotPrice) && modalHotPrice > 0)
    || (variantAvailability.cold && !isNaN(modalColdPrice) && modalColdPrice > 0)
    || (variantAvailability.blended && !isNaN(modalBlendedPrice) && modalBlendedPrice > 0)
  );

/* FIXED ICED DRINKS */

if (!isNaN(fixedPrice)) {

  modalColdPrice =
    fixedPrice;

  selectedTemp = 'cold';

  hasTemperatureOption = false;
}

/* SINGLE BLENDED DRINKS */

if (
  (isNaN(modalHotPrice) || modalHotPrice <= 0)
  &&
  (isNaN(modalColdPrice) || modalColdPrice <= 0)
  &&
  (variantAvailability.blended && !isNaN(modalBlendedPrice) && modalBlendedPrice > 0)
) {

  selectedTemp = 'blended';

  hasTemperatureOption = false;
}

/* HIDE TEMP FOR FIXED DRINKS */

if (!isNaN(fixedPrice)) {

  hasTemperatureOption = false;
}

  const tempSection =
    document.getElementById(
      'modal-temp-section'
    );

  const hotBtn =
    document.getElementById(
      'temp-hot'
    );

  const coldBtn =
    document.getElementById(
      'temp-cold'
    );

  const blendedBtn =
    document.getElementById(
      'temp-blended'
    );

  if (hasTemperatureOption) {

    tempSection.style.display = '';

    [hotBtn, coldBtn, blendedBtn]
      .forEach(btn => {

        btn.classList.remove('active');
      });

    hotBtn.style.display =
      (variantAvailability.hot && !isNaN(modalHotPrice) && modalHotPrice > 0)
        ? 'flex'
        : 'none';

    coldBtn.style.display =
      (variantAvailability.cold && !isNaN(modalColdPrice) && modalColdPrice > 0)
        ? 'flex'
        : 'none';

    blendedBtn.style.display =
      (variantAvailability.blended && !isNaN(modalBlendedPrice) && modalBlendedPrice > 0)
        ? 'flex'
        : 'none';

    if (variantAvailability.hot && !isNaN(modalHotPrice) && modalHotPrice > 0) {

      selectedTemp = 'hot';

      hotBtn.classList.add('active');

    } else if (variantAvailability.cold && !isNaN(modalColdPrice) && modalColdPrice > 0) {

      selectedTemp = 'cold';

      coldBtn.classList.add('active');

    } else if (variantAvailability.blended && !isNaN(modalBlendedPrice) && modalBlendedPrice > 0) {

      selectedTemp = 'blended';

      blendedBtn.classList.add('active');

    }
  } else {

    tempSection.style.display = 'none';
  }

  /* MILK SECTION */

const milkSections =
  document.querySelectorAll(
    '.option-section'
  );

const milkSection =
  [...milkSections].find(section =>
    section.querySelector('.option-label')
      ?.innerText
      .includes('MILK')
  );

if (milkSection) {

  milkSection.style.display =
    (
      hasMilkOption
      || optionalMilk
    )
      ? ''
      : 'none';
}

  /* CONTENT */

  const drinkName =
    card.querySelector('.drink-name')
      ?.innerText || '';

  const cardImg =
    card.querySelector('img');

  const modalImg =
    document.getElementById(
      'modal-image'
    );

  if (cardImg && modalImg) {

    modalImg.src =
      cardImg.src;

    modalImg.alt =
      drinkName;
  }

  document.getElementById(
    'modal-drink-name'
  ).innerText =
    drinkName;

  document.getElementById(
    'modal-qty'
  ).innerText =
    modalQty;

/* RESET MILK BUTTONS */

document
  .querySelectorAll(
    '#milk-container .milk-btn'
  )
  .forEach(btn => {

    btn.classList.remove('active');

  });

/* MILK DEFAULT STATE */

selectedMilk = '';

modalMilkPrice = 0;

  /* RESET ADDONS */

document
  .querySelectorAll(
    '#addons-container .toggle-btn'
  )
  .forEach(btn => {

    btn.classList.remove('active');
  });

  /* RESET NOTES */

  const notesInput =
    document.querySelector(
      '.special-instructions'
    );

  if (notesInput) {

    notesInput.value = '';
  }

  updateModalPrice();

  populateMilkOptions();
  populateAddOnsContainer();

  document
    .getElementById('drink-modal')
    .classList.add('show');
};


/* =========================================================
   POPULATE ADD-ONS
========================================================= */

function isMilkRelatedAddon(addonName) {

  const lowerName =
    String(addonName || '')
      .toLowerCase();

  return lowerName.includes('milk');
}


/* =========================================================
   ADD-ONS
========================================================= */

function populateAddOnsContainer() {

  const container =
    document.getElementById(
      'addons-container'
    );

  if (!container) return;

  /* PREVENT REBUILDING */

  if (
  addonsInitialized
  &&
  container.children.length > 0
) {
  return;
}

  /* CLEAR EXISTING */

  container.innerHTML = '';

  /* FILTER NON-MILK ADDONS */

  const nonMilkAddons =
    addOnItems.filter(addon => {

      if (
        isMilkRelatedAddon(
          addon.name
        )
      ) {
        return false;
      }

      const price =
        addon.priceFixed
        || addon.priceHot
        || addon.priceCold
        || addon.priceBlended
        || 0;

      return price > 0;
    });

  /* RENDER BUTTONS */

  nonMilkAddons.forEach(addon => {

    const price =
      addon.priceFixed
      || addon.priceHot
      || addon.priceCold
      || addon.priceBlended
      || 0;

    const priceDisplay =
      `(+RM ${price.toFixed(2)})`;

    const btn =
      document.createElement(
        'button'
      );

    btn.type = 'button';

    btn.className =
      'option-btn toggle-btn';

    btn.innerText =
      `${escapeHtml(addon.name)} ${priceDisplay}`;

    btn.addEventListener(
      'click',
      e => {

        e.preventDefault();

        toggleAddon(
          btn,
          addon.name,
          price
        );

      }
    );

    container.appendChild(btn);

  });

  /* MARK AS INITIALIZED */

  addonsInitialized = true;
}


/* =========================================================
   MILK OPTIONS
========================================================= */

function populateMilkOptions() {

  const container =
    document.getElementById(
      'milk-container'
    );

  if (!container) return;

  /* PREVENT REBUILDING */

  if (
  milkOptionsInitialized
  &&
  container.children.length > 0
) {
  return;
}

  /* CLEAR EXISTING */

  container.innerHTML = '';

  /* GET MILK OPTIONS */

  const milkAddons =
    addOnItems.filter(addon => {

      if (
        !isMilkRelatedAddon(
          addon.name
        )
      ) {
        return false;
      }

      const price =
        addon.priceFixed
        || addon.priceHot
        || addon.priceCold
        || addon.priceBlended
        || 0;

      return price > 0;
    });

  /* DATABASE MILK OPTIONS */

  if (milkAddons.length > 0) {

    milkAddons.forEach(milk => {

      let price =
      milk.priceFixed
      || milk.priceHot
      || milk.priceCold
      || milk.priceBlended
      || 0;

    /* FRESH MILK IS FREE */

    if (
      milk.name
        .toLowerCase()
        .includes('fresh milk')
    ) {

      price = 0;
    }

      const priceDisplay =
      price > 0
        ? `(+RM ${price.toFixed(2)})`
        : '';

      const btn =
        document.createElement(
          'button'
        );

      btn.type = 'button';

      btn.className =
      'option-btn milk-btn';

      btn.innerText =
        `${escapeHtml(milk.name)} ${priceDisplay}`.trim();

      btn.addEventListener(
        'click',
        e => {

          e.preventDefault();

          selectOption(
          btn,
          'milk',
          price
        );
        }
      );

      container.appendChild(btn);

    });

  } else {

    /* STATIC FALLBACK */

    const staticMilks = [

      {
        name: 'Fresh Milk',
        price: 0
      },

      {
        name: 'Oatmilk',
        price: 2.00
      },

      {
        name: 'Coconut Milk',
        price: 2.00
      }

    ];

    staticMilks.forEach(milk => {

      const priceDisplay =
        milk.price > 0
          ? `(+RM ${milk.price.toFixed(2)})`
          : '';

      const btn =
        document.createElement(
          'button'
        );

      btn.type = 'button';

      btn.className =
      'option-btn milk-btn';

      btn.innerText =
        `${milk.name} ${priceDisplay}`.trim();

      btn.addEventListener(
        'click',
        e => {

          e.preventDefault();

          selectOption(
          btn,
          'milk',
          milk.price
        );
        }
      );

      container.appendChild(btn);

    });
  }

  /* MARK AS INITIALIZED */

  milkOptionsInitialized = true;
}


/* =========================================================
   CLOSE MODAL
========================================================= */

window.closeDrinkModal = function() {

  document
    .getElementById('drink-modal')
    .classList.remove('show');
};


/* =========================================================
   TEMPERATURE
========================================================= */

window.selectTemp = function(btn, type) {
  const selectedItem = menuItems.find(item => String(item.id) === String(selectedMenuItemId));
  if (!selectedItem || !isVariantAvailable(selectedItem, type)) {
    showMenuCartToast('That drink variant is currently unavailable.');
    return;
  }
  selectedTemp = type;

  btn.parentElement
    .querySelectorAll('.option-btn')
    .forEach(b => {

      b.classList.remove('active');
    });

  btn.classList.add('active');

  updateModalPrice();
};


/* =========================================================
   MILK
========================================================= */

window.selectOption = function(
  btn,
  group,
  extraPrice
) {

  const alreadyActive =
    btn.classList.contains('active');

  btn.parentElement
    .querySelectorAll('.option-btn')
    .forEach(b => {

      b.classList.remove('active');
    });

  /* TOGGLE OFF */

  if (alreadyActive) {

    selectedMilk = '';

    modalMilkPrice = 0;

    updateModalPrice();

    return;
  }

  btn.classList.add('active');

  selectedMilk =
    btn.innerText
      .split('(+')[0]
      .replace('(Free)', '')
      .trim();

  modalMilkPrice =
  Number(extraPrice || 0);

  updateModalPrice();
};


/* =========================================================
   ADDONS
========================================================= */

window.toggleAddon = function(
  btn,
  addonName,
  price
) {

  btn.classList.toggle('active');

  if (
    btn.classList.contains('active')
  ) {

    if (
      !selectedAddons.includes(addonName)
    ) {

      selectedAddons.push(addonName);

      modalAddonPrice += price;
    }

  } else {

    selectedAddons =
      selectedAddons.filter(
        addon => addon !== addonName
      );

   modalAddonPrice =
  Math.max(
    0,
    modalAddonPrice - price
  );
  }

  updateModalPrice();
};


/* =========================================================
   QUANTITY
========================================================= */

window.changeModalQty = function(change) {

  modalQty =
    Math.max(
      1,
      modalQty + change
    );

  document.getElementById(
    'modal-qty'
  ).innerText =
    modalQty;

  updateModalPrice();
};


/* =========================================================
   PRICE
========================================================= */

function updateModalPrice() {
  const selectedItem = menuItems.find(item => String(item.id) === String(selectedMenuItemId));
  if (selectedItem && !isVariantAvailable(selectedItem, selectedTemp)) return;

  let base = 0;

  if (selectedTemp === 'hot') {

    base = modalHotPrice;

  } else if (selectedTemp === 'cold') {

    base = modalColdPrice;

  } else {

    base =
      modalBlendedPrice
      || modalColdPrice;
  }

  const total =
    (
      base
      +
      modalMilkPrice
      +
      modalAddonPrice
    ) * modalQty;

  document.getElementById(
    'modal-total-price'
  ).innerText =
    total.toFixed(2);
}


/* =========================================================
   FLOATING CART
========================================================= */

function updateFloatingCart() {

  const badgeCount = document.getElementById('bottom-nav-cart-count');
  const totalText = document.getElementById('bottom-nav-cart-total');

  if (!badgeCount || !totalText) return;

  const sourceItems = MENU_ORDER_MODE === 'bulk' ? menuBulkCart : cart;
  const items = Array.isArray(sourceItems)
    ? sourceItems.filter(item => item && typeof item === 'object')
    : [];

  let totalItems = 0;
  let totalPrice = 0;

  items.forEach(item => {
    const quantity = Number(item.quantity) || 0;
    const price = Number(item.price) || 0;
    totalItems += quantity;
    totalPrice += price * quantity;
  });

  badgeCount.innerText = totalItems;
  totalText.innerText = `RM ${totalPrice.toFixed(2)}`;

  const isBulkMode = MENU_ORDER_MODE === 'bulk';
  window.MCoffeeActiveCartCount = isBulkMode ? totalItems : null;

  const unitLabel = document.getElementById('bottom-nav-cart-unit');
  if (unitLabel) {
    unitLabel.textContent = isBulkMode
      ? (totalItems === 1 ? 'cup' : 'cups')
      : (totalItems === 1 ? 'item' : 'items');
  }

  const cartSummary = document.getElementById('nav-cart');
  if (cartSummary) {
    cartSummary.setAttribute('aria-label', isBulkMode ? 'Bulk cart quantity' : 'Cart quantity');
  }

  const cartLink = document.querySelector('#bottom-nav .bottom-nav-price-link');
  if (cartLink) {
    cartLink.href = isBulkMode ? 'schedule-bulk-order.html#bulk-order-summary' : 'cart.html';
    cartLink.setAttribute('aria-label', isBulkMode ? 'Review bulk cart' : 'View cart');

    const cartLinkLabel = cartLink.querySelector('.bottom-nav-price-label');
    if (cartLinkLabel) {
      cartLinkLabel.textContent = isBulkMode ? 'Review bulk cart' : 'View cart';
    }
  }

  if (typeof window.updateCartBadge === 'function') {
    window.updateCartBadge();
  }
}

/* =========================================================
   ADD TO CART
========================================================= */

window.confirmAddToCart = async function() {
  const selectedItem = menuItems.find(item => String(item.id) === String(selectedMenuItemId));
  if (!selectedItem || selectedItem.isArchived || selectedItem.available === false || !isVariantAvailable(selectedItem, selectedTemp)) {
    showMenuCartToast('This drink or selected variant is no longer available. Please choose another item.');
    closeDrinkModal();
    return;
  }

  const drinkName =
    document.getElementById(
      'modal-drink-name'
    ).innerText;

  const drinkImage =
    document.getElementById(
      'modal-image'
    ).src;

  let basePrice = 0;

  if (selectedTemp === 'hot') {

    basePrice = modalHotPrice;

  } else if (selectedTemp === 'cold') {

    basePrice = modalColdPrice;

  } else {

    basePrice =
      modalBlendedPrice
      || modalColdPrice;
  }

  const finalPrice =
    (
      basePrice
      +
      modalMilkPrice
      +
      modalAddonPrice
    );

  const notesInput =
    document.querySelector(
      '.special-instructions'
    );

  const notes =
    notesInput
      ? notesInput.value
      : '';

  const selectedAddonIds = [
    ...selectedAddons,
    ...(selectedMilk ? [selectedMilk] : [])
  ].map(addonName => {
    const addon = addOnItems.find(item =>
      String(item.name || '').trim().toLowerCase() === String(addonName).trim().toLowerCase()
    );
    return addon?.id ? String(addon.id) : null;
  });

  const cartItem = {

    id: Date.now(),

    menu_item_id: selectedMenuItemId,

    addon_ids: selectedAddonIds,

    name: drinkName,

    image: drinkImage,

    quantity: modalQty,

    temperature:
  hasTemperatureOption
    ? (
        selectedTemp === 'hot'
          ? 'Hot'
          : selectedTemp === 'cold'
            ? 'Cold'
            : 'Blended'
      )
    : '',

    milkSelected: Boolean(selectedMilk),

   milk: selectedMilk || '',

    addons: [...selectedAddons],

    notes: notes,

    price: Number(
      finalPrice.toFixed(2)
    )
  };

  /* EDIT EXISTING ITEM */

  const editingData =
    localStorage.getItem(
      'editingCartItem'
    );

  const bulkEditingData =
    MENU_ORDER_MODE === 'bulk'
      ? localStorage.getItem('bulkEditingCartItem')
      : null;

  if (MENU_ORDER_MODE === 'bulk') {

    if (editingData) {
      showMenuCartToast('Please finish editing your regular cart in Order Now mode.');
      return;
    }

    if (!menuBulkCartReady) {
      showMenuCartToast('Bulk cart is not ready yet. Please refresh and try again.');
      return;
    }

    const previousBulkCart = [...menuBulkCart];
    let isEditingBulkItem = false;

    if (bulkEditingData) {
      let parsedBulkEdit;

      try {
        parsedBulkEdit = JSON.parse(bulkEditingData);
      } catch (error) {
        console.error('[Bulk Menu] Invalid bulk edit data:', error);
        showMenuCartToast('Unable to edit this item. Please return to your bulk cart and try again.');
        return;
      }

      if (!Number.isInteger(parsedBulkEdit.index) || !menuBulkCart[parsedBulkEdit.index]) {
        showMenuCartToast('This bulk cart item could not be found. Please return to your bulk cart.');
        return;
      }

      menuBulkCart[parsedBulkEdit.index] = cartItem;
      isEditingBulkItem = true;
    } else {
      menuBulkCart.push(cartItem);
    }

    try {
      await saveMenuBulkCart();
    } catch (error) {
      menuBulkCart = previousBulkCart;
      updateFloatingCart();
      console.error('[Bulk Menu] Failed to save bulk cart:', error);
      showMenuCartToast(isEditingBulkItem
        ? 'Unable to update this item. Please try again.'
        : 'Unable to add this item. Please try again.');
      return;
    }

    if (isEditingBulkItem) {
      localStorage.removeItem('bulkEditingCartItem');
    }

    updateFloatingCart();
    closeDrinkModal();
    showMenuCartToast(isEditingBulkItem ? 'Bulk order item updated!' : 'Item added to bulk order!');

    if (isEditingBulkItem) {
      window.setTimeout(() => {
        window.location.assign('schedule-bulk-order.html#bulk-order-summary');
      }, 350);
    }

    return;
  }

  if (editingData) {

    const parsed =
      JSON.parse(editingData);

    cart[parsed.index] =
      cartItem;

    localStorage.removeItem(
      'editingCartItem'
    );

  } else {

    cart.push(cartItem);
  }

  localStorage.setItem(
  'cart',
  JSON.stringify(cart)
);

/* UPDATE NAVBAR BADGE */
updateCartBadge();

/* UPDATE FLOATING CART */
updateFloatingCart();

closeDrinkModal();

  /* TOAST */

  const toast =
    document.getElementById(
      'cart-toast'
    );

  if (toast) {

    toast.classList.add('show');

    setTimeout(() => {

      toast.classList.remove('show');

    }, 2000);
  }

  /* RETURN TO CART AFTER EDIT */

  if (editingData) {

    setTimeout(() => {

      window.location.href =
        'cart.html';

    }, 500);
  }
};


/* =========================================================
   LIGHTBOX
========================================================= */

window.openImageLightbox = function(event) {

  if (event) {

    event.stopPropagation();
  }

  const modalImg =
    document.getElementById(
      'modal-image'
    );

  const lightbox =
    document.getElementById(
      'image-lightbox'
    );

  const lightboxImg =
    document.getElementById(
      'lightbox-image'
    );

  if (
    !modalImg
    ||
    !lightbox
    ||
    !lightboxImg
  ) return;

  lightboxImg.src =
    modalImg.src;

  lightboxImg.alt =
    modalImg.alt;

  lightbox.classList.add('show');
};


window.closeImageLightbox = function() {

  const lightbox =
    document.getElementById(
      'image-lightbox'
    );

  if (lightbox) {

    lightbox.classList.remove('show');
  }
};


/* =========================================================
   LOAD EDIT ITEM
========================================================= */

function loadEditingCartItem() {

  const editingKey =
    MENU_ORDER_MODE === 'bulk'
      ? 'bulkEditingCartItem'
      : 'editingCartItem';

  const editingData = localStorage.getItem(editingKey);

  if (!editingData) return;

  const parsed =
    JSON.parse(editingData);
    /* ONLY OPEN FROM EDIT */

if (!parsed.fromEdit) {

  localStorage.removeItem(editingKey);

  return;
}

  const item =
    parsed.item;

  const cards =
    document.querySelectorAll(
      '.drink-card'
    );

  let matchedCard = null;

  cards.forEach(card => {

    const menuId = card.dataset.menuId;
    const name = card.querySelector('.drink-name')?.innerText.trim();

    if (menuId && String(menuId) === String(item.menu_item_id || '')) {

      matchedCard = card;

    } else if (!matchedCard && name === item.name) {

      matchedCard = card;
    }
  });

  if (!matchedCard) return;

  requestAnimationFrame(() => {

  openDrinkModal({
    target: matchedCard
  });

  requestAnimationFrame(() => {

    /* RESTORE TEMP */

    if (item.temperature) {

      const restoredTemp =
        item.temperature
          .trim()
          .toLowerCase();

      selectedTemp =
        restoredTemp;

      const hotBtn =
        document.getElementById(
          'temp-hot'
        );

      const coldBtn =
        document.getElementById(
          'temp-cold'
        );

      const blendedBtn =
        document.getElementById(
          'temp-blended'
        );

      [hotBtn, coldBtn, blendedBtn]
        .forEach(btn => {

          if (!btn) return;

          btn.classList.remove(
            'active'
          );
        });

      if (
        restoredTemp === 'hot'
        &&
        hotBtn
      ) {

        hotBtn.classList.add(
          'active'
        );

      } else if (
        restoredTemp === 'cold'
        &&
        coldBtn
      ) {

        coldBtn.classList.add(
          'active'
        );

      } else if (
        restoredTemp === 'blended'
        &&
        blendedBtn
      ) {

        blendedBtn.classList.add(
          'active'
        );
      }
    }

    /* RESTORE MILK */

    selectedMilk =
    item.milk || '';

    modalMilkPrice = 0;

document
  .querySelectorAll(
    '#milk-container .option-btn'
  )
  .forEach(btn => {

    btn.classList.remove('active');

    const milkText =
      btn.innerText
        .split('(+')[0]
        .trim();

    if (
      milkText === selectedMilk
    ) {

      btn.classList.add('active');

      const match =
        btn.innerText.match(
          /\+RM\s([\d.]+)/
        );

      /* FRESH MILK IS FREE */

      if (
        selectedMilk
          .toLowerCase()
          .includes('fresh milk')
      ) {

        modalMilkPrice = 0;

      } else {

        modalMilkPrice =
          match
            ? parseFloat(match[1])
            : 0;
      }
    }
  });

    /* RESTORE ADDONS */

    selectedAddons =
      item.addons || [];

    modalAddonPrice = 0;

    document
      .querySelectorAll(
        '#addons-container .toggle-btn'
      )
      .forEach(btn => {

        btn.classList.remove('active');

        const addonText =
          btn.innerText
            .split('(+')[0]
            .trim();

        if (
          selectedAddons.includes(
            addonText
          )
        ) {

          btn.classList.add(
            'active'
          );

          const match =
            btn.innerText.match(
              /\+RM\s([\d.]+)/
            );

          const addonPrice =
          match
            ? parseFloat(match[1])
            : 0;

        modalAddonPrice += addonPrice;
        }
      });

    /* NOTES */

    const notesInput =
      document.querySelector(
        '.special-instructions'
      );

    if (notesInput) {

      notesInput.value =
        item.notes || '';
    }

   /* RESTORE QUANTITY */

    modalQty =
      item.quantity || 1;

    document.getElementById(
      'modal-qty'
    ).innerText =
      modalQty;

    updateModalPrice();

    /* CLEAR EDIT FLAG */

    parsed.fromEdit = false;

    localStorage.setItem(
      editingKey,
      JSON.stringify(parsed)
    );

  });

});
}

/* =========================================================
   BUTTON ALIASES
========================================================= */

window.decreaseQty = function() {

  changeModalQty(-1);
};

window.increaseQty = function() {

  changeModalQty(1);
};

window.addToCart = function() {

  confirmAddToCart();
};

/* =========================================================
   HERO CAROUSEL
========================================================= */

function initializeHeroCarousel() {

  const carousel =
    document.getElementById('hero-carousel');

  if (!carousel) return;


  const slides =
    carousel.querySelectorAll('.hero-slide');

  const dots =
    carousel.querySelectorAll('.hero-dot');

  const prevButton =
    document.getElementById('hero-prev');

  const nextButton =
    document.getElementById('hero-next');


  /* STOP IF SLIDES ARE MISSING */

  if (!slides.length) return;


  let currentSlide = 0;

  let autoplayTimer = null;


  /* =======================================================
     SHOW SLIDE
  ======================================================= */

  function showSlide(index) {

    currentSlide =
      (index + slides.length) % slides.length;

    if (MENU_ORDER_MODE === 'bulk') {
      document.body.classList.toggle(
        'bulk-order-banner-first-slide',
        currentSlide === 0
      );
    }

    slides.forEach((slide, i) => {

      slide.classList.toggle(
        'active',
        i === currentSlide
      );

    });


    dots.forEach((dot, i) => {
      const isActive = i === currentSlide;

      dot.classList.toggle('active', isActive);

      if (isActive) {
        dot.setAttribute('aria-current', 'true');
      } else {
        dot.removeAttribute('aria-current');
      }
    });

  }


  /* =======================================================
     NEXT SLIDE
  ======================================================= */

  function nextSlide() {

    showSlide(currentSlide + 1);

  }


  /* =======================================================
     PREVIOUS SLIDE
  ======================================================= */

  function previousSlide() {

    showSlide(currentSlide - 1);

  }


  /* =======================================================
     STOP AUTOPLAY
  ======================================================= */

  function stopAutoplay() {

    if (autoplayTimer !== null) {

      clearInterval(autoplayTimer);

      autoplayTimer = null;

    }

  }


  /* =======================================================
     START AUTOPLAY
  ======================================================= */

  function startAutoplay() {

    stopAutoplay();

    autoplayTimer =
      setInterval(() => {

        nextSlide();

      }, 5000);

  }


  /* =======================================================
     NEXT BUTTON
  ======================================================= */

  if (nextButton) {

    nextButton.addEventListener(
      'click',
      event => {

        event.preventDefault();

        nextSlide();

        startAutoplay();

      }
    );

  }


  /* =======================================================
     PREVIOUS BUTTON
  ======================================================= */

  if (prevButton) {

    prevButton.addEventListener(
      'click',
      event => {

        event.preventDefault();

        previousSlide();

        startAutoplay();

      }
    );

  }


  /* =======================================================
     DOT NAVIGATION
  ======================================================= */

  dots.forEach(dot => {

    dot.addEventListener(
      'click',
      event => {

        event.preventDefault();

        const slideIndex =
          Number(dot.dataset.slide);


        if (Number.isNaN(slideIndex)) {

          return;

        }


        showSlide(slideIndex);

        startAutoplay();

      }
    );

  });


  /* =======================================================
     PAUSE ON DESKTOP HOVER
  ======================================================= */

  carousel.addEventListener(
    'mouseenter',
    stopAutoplay
  );


  carousel.addEventListener(
    'mouseleave',
    startAutoplay
  );


  /* =======================================================
     MOBILE SWIPE SUPPORT
  ======================================================= */

  let touchStartX = 0;

  let touchEndX = 0;


  carousel.addEventListener(
    'touchstart',
    event => {

      touchStartX =
        event.changedTouches[0].screenX;

    },
    { passive: true }
  );


  carousel.addEventListener(
    'touchend',
    event => {

      touchEndX =
        event.changedTouches[0].screenX;


      const swipeDistance =
        touchEndX - touchStartX;


      /* SWIPE LEFT = NEXT */

      if (swipeDistance < -50) {

        nextSlide();

        startAutoplay();

      }


      /* SWIPE RIGHT = PREVIOUS */

      if (swipeDistance > 50) {

        previousSlide();

        startAutoplay();

      }

    },
    { passive: true }
  );


  /* =======================================================
     INITIAL SLIDE
  ======================================================= */

  showSlide(0);


  /* =======================================================
     START AUTOMATIC SLIDE
  ======================================================= */

  startAutoplay();

}

/* =========================================================
   INIT
========================================================= */

updateCartBadge();

updateFloatingCart();