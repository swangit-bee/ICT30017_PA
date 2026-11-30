// ── M Coffee Admin — Menu Management JS ──

let menuItems = [];
let editingId = null;
let deletingId = null;
let activeCategory = 'All';
let currentPage = 1;
const ITEMS_PER_PAGE = 12;
let imageObserver = null;
let realtimeRenderTimeout = null;

const CATEGORY_DISPLAY_ORDER = ['Coffee', 'Non-Coffee', 'Tea', 'Smoothies', 'Add On'];

let menuCategories = [];
const escapeCategoryHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

async function loadMenuCategories() {
  const { data, error } = await supabase.from('menu_categories')
    .select('id,name,is_active,is_system,display_order')
    .order('display_order', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw error;
  menuCategories = Array.isArray(data) ? data : [];
  populateMenuCategorySelect();
  renderCategoryManagerList();
  renderCategoryFilters();
  return menuCategories;
}

function populateMenuCategorySelect() {
  const select = document.getElementById('f-category');
  if (!select) return;
  const previous = select.value;
  const active = menuCategories.filter(category => category.is_active !== false);
  const names = active.length ? active.map(category => category.name) :
    [...new Set(menuItems.map(item => item.category).filter(Boolean))];
  select.innerHTML = '<option value="">Select category</option>' + names.map(name =>
    '<option value="' + escapeCategoryHtml(name) + '">' +
      escapeCategoryHtml(toCategoryLabel(name)) + '</option>'
  ).join('');
  if (names.includes(previous)) select.value = previous;
}

function setCategoryManagerMessage(message, isError = false) {
  const element = document.getElementById('category-manager-message');
  if (!element) return;
  element.textContent = message || '';
  element.style.color = isError ? 'var(--danger)' : 'var(--text-secondary)';
}

function renderCategoryManagerList() {
  const container = document.getElementById('category-manager-list');
  if (!container) return;
  if (!menuCategories.length) {
    container.innerHTML = '<div class="empty-state">No categories found.</div>';
    return;
  }
  container.innerHTML = menuCategories.map(category => {
    const count = menuItems.filter(item => item.category === category.name).length;
    const active = category.is_active !== false;
    const system = category.is_system === true;
    const controls = system
      ? '<span class="category-status system">Built-in</span>'
      : '<button type="button" class="btn btn-secondary" data-category-action="rename" data-category-id="' + Number(category.id) + '">Rename</button>' +
        '<button type="button" class="btn btn-secondary" data-category-action="toggle" data-category-id="' + Number(category.id) + '"' +
        (active && count > 0 ? ' disabled title="Reassign menu items before deactivating"' : '') + '>' +
        (active ? (count > 0 ? 'In use' : 'Deactivate') : 'Activate') + '</button>';
    return '<div class="category-manager-row"><div><div class="category-manager-name">' +
      escapeCategoryHtml(category.name) + '</div><div class="category-manager-meta">' +
      count + ' menu item' + (count === 1 ? '' : 's') + '</div></div><div class="category-manager-actions">' +
      '<span class="category-status ' + (active ? '' : 'inactive') + '">' + (active ? 'Active' : 'Inactive') +
      '</span>' + controls + '</div></div>';
  }).join('');
  container.querySelectorAll('[data-category-action]').forEach(button => {
    button.addEventListener('click', () => {
      const id = Number(button.dataset.categoryId);
      if (button.dataset.categoryAction === 'rename') renameMenuCategory(id);
      if (button.dataset.categoryAction === 'toggle') toggleMenuCategoryStatus(id);
    });
  });
}

async function openCategoryManager() {
  openModal('category-modal');
  setCategoryManagerMessage('Loading categories…');
  try {
    await loadMenuCategories();
    setCategoryManagerMessage('');
  } catch (error) {
    console.error('[Menu Categories] Load failed:', error);
    setCategoryManagerMessage(error.message || 'Unable to load categories.', true);
  }
}

async function createMenuCategory() {
  const input = document.getElementById('new-category-name');
  const name = String(input?.value || '').trim().replace(/\s+/g, ' ');
  if (!name) return setCategoryManagerMessage('Enter a category name first.', true);
  if (menuCategories.some(category => category.name.toLowerCase() === name.toLowerCase())) {
    return setCategoryManagerMessage('A category with this name already exists.', true);
  }
  const displayOrder = menuCategories.reduce((max, category) =>
    Math.max(max, Number(category.display_order) || 0), 0) + 10;
  try {
    const { error } = await supabase.from('menu_categories').insert([{ name, display_order: displayOrder }]);
    if (error) throw error;
    input.value = '';
    await loadMenuCategories();
    setCategoryManagerMessage('Category added successfully.');
    if (typeof showToast === 'function') showToast('Category added successfully.', 'success');
  } catch (error) {
    console.error('[Menu Categories] Create failed:', error);
    setCategoryManagerMessage(error.message || 'Unable to add category.', true);
  }
}

async function renameMenuCategory(id) {
  const category = menuCategories.find(item => Number(item.id) === Number(id));
  if (!category || category.is_system) return;
  const requested = window.prompt('Enter the new category name:', category.name);
  if (requested === null) return;
  const name = requested.trim().replace(/\s+/g, ' ');
  if (!name) return setCategoryManagerMessage('Category name cannot be empty.', true);
  if (menuCategories.some(item => Number(item.id) !== Number(id) && item.name.toLowerCase() === name.toLowerCase())) {
    return setCategoryManagerMessage('A category with this name already exists.', true);
  }
  try {
    const { error } = await supabase.from('menu_categories').update({ name }).eq('id', id);
    if (error) throw error;
    const { data, error: menuError } = await supabase.from('menu').select('*');
    if (menuError) throw menuError;
    menuItems = normalizeMenuCollection(data);
    await loadMenuCategories();
    renderCategoryFilters();
    renderMenu();
    setCategoryManagerMessage('Category renamed and linked menu items updated.');
  } catch (error) {
    console.error('[Menu Categories] Rename failed:', error);
    setCategoryManagerMessage(error.message || 'Unable to rename category.', true);
  }
}

async function toggleMenuCategoryStatus(id) {
  const category = menuCategories.find(item => Number(item.id) === Number(id));
  if (!category || category.is_system) return;
  const itemCount = menuItems.filter(item => item.category === category.name).length;
  if (category.is_active !== false && itemCount > 0) {
    return setCategoryManagerMessage('Reassign all menu items before deactivating this category.', true);
  }
  try {
    const { error } = await supabase.from('menu_categories')
      .update({ is_active: category.is_active === false }).eq('id', id);
    if (error) throw error;
    await loadMenuCategories();
    setCategoryManagerMessage(category.is_active === false ? 'Category activated.' : 'Category deactivated.');
  } catch (error) {
    console.error('[Menu Categories] Status update failed:', error);
    setCategoryManagerMessage(error.message || 'Unable to update category status.', true);
  }
}



function toCategoryLabel(category) {
  return category === 'Non-Coffee' ? 'Non Coffee' : category;
}

function getCategoryOptionsFromData() {
  const categoriesFromData = [...new Set(menuItems.map(item => item.category).filter(Boolean))];

  const orderedKnown = CATEGORY_DISPLAY_ORDER.filter(cat => categoriesFromData.includes(cat));
  const extra = categoriesFromData
    .filter(cat => !CATEGORY_DISPLAY_ORDER.includes(cat))
    .sort((a, b) => a.localeCompare(b));

  const categories = [...orderedKnown, ...extra];
  return [{ value: 'All', label: 'All' }, ...categories.map(cat => ({ value: cat, label: toCategoryLabel(cat) }))];
}

function getMenuImageValue(item) {
  return item.imageUrl || item.image || '';
}

function normalizeMenuItem(item) {
  const normalized = { ...item };
  
  // Handle both old Firebase names and new Supabase names
  if (!normalized.imageUrl && normalized.image_url) {
    normalized.imageUrl = normalized.image_url;
  } else if (normalized.image_url) {
    normalized.imageUrl = normalized.image_url;
  }
  
  if (!normalized.createdAt && normalized.created_at) {
    normalized.createdAt = normalized.created_at;
  }
  if (!normalized.updatedAt && normalized.updated_at) {
    normalized.updatedAt = normalized.updated_at;
  }
  
  delete normalized.image;
  delete normalized.image_url;
  delete normalized.created_at;
  delete normalized.updated_at;
  
  normalized.available = Boolean(normalized.available);
  if (normalized.price != null) {
    // Backward compatibility for legacy rows that only had `price`
    const legacyPrice = Number(normalized.price);
    if (normalized.price_hot == null) normalized.price_hot = legacyPrice;
    if (normalized.price_cold == null) normalized.price_cold = legacyPrice;
    if (normalized.price_blended == null) normalized.price_blended = legacyPrice;
  }
  if (normalized.price_hot != null) normalized.priceHot = Number(normalized.price_hot);
  if (normalized.price_cold != null) normalized.priceCold = Number(normalized.price_cold);
  if (normalized.price_blended != null) normalized.priceBlended = Number(normalized.price_blended);
  
  delete normalized.price;
  delete normalized.price_hot;
  delete normalized.price_cold;
  delete normalized.price_blended;
  
  return normalized;
}

function normalizeMenuCollection(data) {
  const allItems = Array.isArray(data) ? data : [];
  const list = Array.isArray(allItems) ? allItems : Object.values(allItems || {});
  return list.map(normalizeMenuItem);
}

// Save a single item to Supabase (insert or update)
function buildMenuDbPayload(item, schema = 'snake') {
  const imageValue = item.imageUrl ?? item.image_url ?? item.image ?? '🍵';
  const createdAt = item.createdAt ?? item.created_at;
  const updatedAt = item.updatedAt ?? item.updated_at;
  const priceHot = item.priceHot != null ? Number(item.priceHot) : (item.price_hot != null ? Number(item.price_hot) : null);
  const priceCold = item.priceCold != null ? Number(item.priceCold) : (item.price_cold != null ? Number(item.price_cold) : null);
  const priceBlended = item.priceBlended != null ? Number(item.priceBlended) : (item.price_blended != null ? Number(item.price_blended) : null);

  // Always build snake_case for database compatibility
  const payload = {
    id: item.id,
    name: item.name,
    category: item.category,
    available: Boolean(item.available),
    image_url: imageValue,
    price_hot: priceHot,
    price_cold: priceCold,
    price_blended: priceBlended,
  };

  // Only add timestamps if they exist (avoid NULL conflicts)
  if (createdAt) payload.created_at = createdAt;
  if (updatedAt) payload.updated_at = updatedAt;

  return payload;
}

async function saveMenuItemToSupabase(item, isNew = false) {
  try {
    const payload = buildMenuDbPayload(item, 'snake');

    const { error } = await supabase
      .from('menu')
      .upsert([payload], { onConflict: 'id' });

    if (error) {
      throw error;
    }

    console.info(`[Supabase] ✓ Menu item ${isNew ? 'inserted' : 'saved'}:`, payload.id);
    return true;
  } catch (error) {
    console.error('[Supabase] Error saving menu item:', error.message, item);
    return false;
  }
}

// Delete a single item from Supabase
async function deleteMenuItemFromSupabase(itemId) {
  try {
    const { error } = await supabase.from('menu').update({ available: false, updated_at: new Date().toISOString() }).eq('id', itemId);
    if (error) throw error;
    console.info('[Supabase] ✓ Menu item archived (unavailable):', itemId);
    return true;
  } catch (error) {
    console.error('[Supabase] Error deleting menu item:', error.message);
    return false;
  }
}

// Initialize menu data from Supabase
function initializeMenu() {
  const checkAuthAndLoad = () => {
    if (!window.supabaseAuthenticated) {
      console.info('[Menu] Waiting for authentication...');
      setTimeout(checkAuthAndLoad, 200);
      return;
    }
    
    console.info('[Menu] ✓ Authenticated. Loading menu from Supabase...');
    loadData('menu', [], (data) => {
      menuItems = normalizeMenuCollection(data);
      console.info(`[Menu] ✓ Menu loaded: ${menuItems.length} items`);
      renderCategoryFilters();
      renderMenu();
      loadMenuCategories().catch(error => { console.error('[Menu Categories]', error); setCategoryManagerMessage(error.message, true); });

      // Watch for real-time changes AFTER initial load (debounced to prevent excessive re-renders)
      watchData('menu', (data) => {
        menuItems = normalizeMenuCollection(data);
        console.info('[Menu] 📡 Menu updated from Supabase (debounced)');
        
        // Debounce: only re-render after 500ms with no new updates
        clearTimeout(realtimeRenderTimeout);
        realtimeRenderTimeout = setTimeout(() => {
          renderCategoryFilters();
          renderMenu();
          renderCategoryManagerList();
        }, 500);
      });
    });
  };
  
  checkAuthAndLoad();
}

// ── Category Filter Chips ──
function renderCategoryFilters() {
  const container = document.getElementById('category-filter');
  const categoryOptions = getCategoryOptionsFromData();
  if (!categoryOptions.some(cat => cat.value === activeCategory)) {
    activeCategory = 'All';
  }

  container.innerHTML = categoryOptions.map(cat => `
    <button class="filter-chip ${cat.value === activeCategory ? 'active' : ''}"
            onclick='setCategory(${JSON.stringify(cat.value)})'>${cat.label}</button>
  `).join('');
}

function setCategory(cat) {
  activeCategory = cat;
  currentPage = 1;
  renderCategoryFilters();
  renderMenu();
}

// ── Render Menu Grid ──
function renderMenu() {
  const grid = document.getElementById('menu-grid');
  const search = document.getElementById('menu-search').value.toLowerCase();
  let items = menuItems.filter(item => {
    const matchCat = activeCategory === 'All' || item.category === activeCategory;
    const matchSearch = item.name.toLowerCase().includes(search) || (item.description || '').toLowerCase().includes(search);
    return matchCat && matchSearch;
  });

  const totalCount = items.length;
  document.getElementById('menu-count').textContent = `${totalCount} item${totalCount !== 1 ? 's' : ''}`;

  if (items.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="empty-icon">🍃</div><div class="empty-title">No items found</div><div class="empty-desc">Try a different search or category filter.</div></div>`;
    renderPaginationControls(0, 0);
    return;
  }

  // Paginate items
  const totalPages = Math.ceil(items.length / ITEMS_PER_PAGE);
  if (currentPage > totalPages) currentPage = totalPages;
  if (currentPage < 1) currentPage = 1;

  const start = (currentPage - 1) * ITEMS_PER_PAGE;
  const end = start + ITEMS_PER_PAGE;
  const paginatedItems = items.slice(start, end);

  grid.innerHTML = paginatedItems.map(item => `
    <div class="menu-card ${item.available ? '' : 'unavailable'}" id="card-${item.id}">
      <div class="avail-badge">
        <span class="badge ${item.available ? 'badge-success' : 'badge-danger'}">
          ${item.available ? 'Available' : 'Sold Out'}
        </span>
      </div>
      <div class="menu-card-top">
        <div class="menu-img">
          ${getMenuImageValue(item) && (String(getMenuImageValue(item)).startsWith('http') || String(getMenuImageValue(item)).startsWith('data:image')) ? `<img class="lazy-image" data-src="${getMenuImageValue(item)}" alt="Drink" style="width:100%;height:100%;object-fit:cover;">` : (getMenuImageValue(item) || '<i class="fas fa-camera"></i>')}
        </div>
        <div class="menu-info">
          <div class="menu-name">${item.name}</div>
          <div class="menu-category">${item.category}</div>
        </div>
      </div>
      ${item.description ? `<div class="menu-desc">${item.description}</div>` : ''}
      <div class="menu-card-footer">
        <div class="menu-price">
          ${renderPriceLabel(item)}
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <label class="toggle" style="width:34px;height:19px;" title="${item.available ? 'Mark as sold out' : 'Mark as available'}">
            <input type="checkbox" ${item.available ? 'checked' : ''} onchange="toggleAvailability('${item.id}', this.checked)" />
            <span class="toggle-slider"></span>
          </label>
          <div class="menu-actions">
            <button class="icon-btn edit" onclick="openEditModal('${item.id}')" title="Edit"><i class="fas fa-pen"></i></button>
            <button class="icon-btn delete" onclick="openDeleteModal('${item.id}')" title="Delete"><i class="fas fa-trash"></i></button>
          </div>
        </div>
      </div>
    </div>`).join('');

  // Render the same numbered pagination pattern used by admin Order Management.
  renderPaginationControls(totalPages, totalCount);

  // Setup lazy-loading for images
  setupLazyImageLoading();
}

function renderPaginationControls(totalPages, totalCount) {
  const container = document.getElementById('pagination-container');
  if (!container) return;
  if (!totalCount) {
    container.innerHTML = '';
    container.style.display = 'none';
    return;
  }

  const start = ((currentPage - 1) * ITEMS_PER_PAGE) + 1;
  const end = Math.min(currentPage * ITEMS_PER_PAGE, totalCount);
  if (totalPages <= 1) {
    container.innerHTML = `<span class="pagination-summary">Showing 1–${totalCount} of ${totalCount} menu items</span>`;
    container.style.display = 'flex';
    return;
  }

  const pageButtons = Array.from({ length: totalPages }, (_, index) => {
    const page = index + 1;
    return `<button type="button" class="pagination-btn ${page === currentPage ? 'active' : ''}" onclick="goToMenuPage(${page})" aria-label="Page ${page}" ${page === currentPage ? 'aria-current="page"' : ''}>${page}</button>`;
  }).join('');

  container.innerHTML = `
    <span class="pagination-summary">Showing ${start}–${end} of ${totalCount} menu items</span>
    <div class="pagination-controls">
      <button type="button" class="pagination-btn" onclick="prevPage()" ${currentPage === 1 ? 'disabled' : ''}>← Previous</button>
      ${pageButtons}
      <button type="button" class="pagination-btn" onclick="nextPage()" ${currentPage === totalPages ? 'disabled' : ''}>Next →</button>
    </div>
  `;
  container.style.display = 'flex';
}

function goToMenuPage(page) {
  const next = Number(page);
  const search = document.getElementById('menu-search').value.toLowerCase();
  const filtered = menuItems.filter(item => {
    const matchCat = activeCategory === 'All' || item.category === activeCategory;
    const matchSearch = item.name.toLowerCase().includes(search) || (item.description || '').toLowerCase().includes(search);
    return matchCat && matchSearch;
  });
  const totalPages = Math.ceil(filtered.length / ITEMS_PER_PAGE);
  if (!Number.isInteger(next) || next < 1 || next > totalPages || next === currentPage) return;
  currentPage = next;
  renderMenu();
  window.scrollTo(0, 0);
}

// ── Lazy-Load Images with Intersection Observer ──
function setupLazyImageLoading() {
  // Kill old observer if it exists
  if (imageObserver) {
    imageObserver.disconnect();
  }

  imageObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const img = entry.target;
        const src = img.getAttribute('data-src');
        if (src) {
          img.src = src;
          img.removeAttribute('data-src');
          imageObserver.unobserve(img);
        }
      }
    });
  }, {
    rootMargin: '50px'
  });

  // Observe all lazy-load images
  document.querySelectorAll('.lazy-image[data-src]').forEach(img => {
    imageObserver.observe(img);
  });
}

function prevPage() {
  if (currentPage > 1) {
    currentPage--;
    renderMenu();
    window.scrollTo(0, 0);
  }
}

function nextPage() {
  const search = document.getElementById('menu-search').value.toLowerCase();
  let items = menuItems.filter(item => {
    const matchCat = activeCategory === 'All' || item.category === activeCategory;
    const matchSearch = item.name.toLowerCase().includes(search) || (item.description || '').toLowerCase().includes(search);
    return matchCat && matchSearch;
  });
  const totalPages = Math.ceil(items.length / ITEMS_PER_PAGE);
  if (currentPage < totalPages) {
    currentPage++;
    renderMenu();
    window.scrollTo(0, 0);
  }
}

function filterMenu() { 
  currentPage = 1;
  renderMenu(); 
}

function usesThreePrices(category) {
  return ['Coffee', 'Non-Coffee', 'Tea'].includes(category);
}

function syncPriceInputs() {
  const category = document.getElementById('f-category').value;
  const threePrices = usesThreePrices(category);
  document.getElementById('single-price-row').style.display = threePrices ? 'none' : 'block';
  document.getElementById('dual-price-row').style.display = threePrices ? 'block' : 'none';

  if (threePrices) {
    if (document.getElementById('f-price-hot').value === '' && document.getElementById('f-price').value) {
      document.getElementById('f-price-hot').value = document.getElementById('f-price').value;
    }
    if (document.getElementById('f-price-cold').value === '' && document.getElementById('f-price').value) {
      document.getElementById('f-price-cold').value = document.getElementById('f-price').value;
    }
    if (document.getElementById('f-price-blended').value === '' && document.getElementById('f-price').value) {
      document.getElementById('f-price-blended').value = document.getElementById('f-price').value;
    }
  } else {
    const fallback = document.getElementById('f-price-hot').value || document.getElementById('f-price-cold').value || document.getElementById('f-price-blended').value || document.getElementById('f-price').value;
    if (fallback && document.getElementById('f-price').value === '') {
      document.getElementById('f-price').value = fallback;
    }
  }
}

function renderPriceLabel(item) {
  if (usesThreePrices(item.category)) {
    const hot = item.priceHot != null ? Number(item.priceHot).toFixed(2) : '—';
    const cold = item.priceCold != null ? Number(item.priceCold).toFixed(2) : '—';
    const blended = item.priceBlended != null ? Number(item.priceBlended).toFixed(2) : '—';
    return `<div class="menu-price-stack"><div class="menu-price-line">Hot RM ${hot}</div><div class="menu-price-line">Cold RM ${cold}</div><div class="menu-price-line">Blended RM ${blended}</div></div>`;
  }

  const fallback = item.priceCold ?? item.priceHot ?? item.priceBlended ?? 0;
  const price = Number(fallback).toFixed(2);
  return `RM ${price}`;
}
function getNextMenuId() {
  // Use only the currently loaded menu items so a fresh database starts at M001
  const sourceItems = menuItems;
  const usedNumbers = sourceItems
    .map(item => {
      const match = String(item.id || '').match(/^M(\d+)$/);
      return match ? Number(match[1]) : null;
    })
    .filter(Number.isInteger);

  const nextNumber = usedNumbers.length ? Math.max(...usedNumbers) + 1 : 1;
  return `M${String(nextNumber).padStart(3, '0')}`;
}

// ── Toggle Availability ──
function toggleAvailability(id, available) {
  const item = menuItems.find(i => i.id === id);
  if (!item) return;
  item.available = available;
  item.updatedAt = new Date().toISOString();
  
  saveMenuItemToSupabase(item, false).then(ok => {
    if (ok) {
      showToast(`"${item.name}" marked as ${available ? 'available' : 'sold out'}.`, 'success');
    } else {
      showToast('Failed to update availability.', 'error');
    }
  });
  renderMenu();
}

// ── Add Modal ──
function openAddModal() {
  editingId = null;
  document.getElementById('modal-title').textContent = 'Add New Item';
  document.getElementById('modal-save-btn').innerHTML = '<i class="fas fa-plus"></i> Add Item';
  clearForm();
  syncPriceInputs();
  openModal('item-modal');
}

// ── Edit Modal ──
function openEditModal(id) {
  editingId = id;
  const item = menuItems.find(i => i.id === id);
  if (!item) return;
  document.getElementById('modal-title').textContent = 'Edit Item';
  document.getElementById('modal-save-btn').innerHTML = '<i class="fas fa-check"></i> Save Changes';
  document.getElementById('f-name').value      = item.name;
  document.getElementById('f-category').value  = item.category;
  if (usesThreePrices(item.category)) {
    document.getElementById('f-price-hot').value = item.priceHot != null ? item.priceHot : '';
    document.getElementById('f-price-cold').value = item.priceCold != null ? item.priceCold : '';
    document.getElementById('f-price-blended').value = item.priceBlended != null ? item.priceBlended : '';
    document.getElementById('f-price').value = '';
  } else {
    const fallbackSingle = item.priceCold ?? item.priceHot ?? item.priceBlended ?? '';
    document.getElementById('f-price').value     = fallbackSingle;
    document.getElementById('f-price-hot').value = '';
    document.getElementById('f-price-cold').value = '';
    document.getElementById('f-price-blended').value = '';
  }
  document.getElementById('f-available').checked = item.available;

  document.getElementById('f-image-upload').value = '';
  const imageValue = getMenuImageValue(item);
  const isImage = imageValue && (String(imageValue).startsWith('http') || String(imageValue).startsWith('data:image'));
  document.getElementById('f-image-data').value = isImage ? imageValue : '';
  document.getElementById('image-preview').innerHTML = isImage 
    ? `<img src="${imageValue}" style="width:100%;height:100%;object-fit:cover;" />` 
    : `<i class="fas fa-camera" style="color:var(--text-muted); font-size:0.9rem;"></i>`;

  syncPriceInputs();
  openModal('item-modal');
}

// ── Save Item (Add or Edit) ──
async function saveItem() {
  const name     = document.getElementById('f-name').value.trim();
  const category = document.getElementById('f-category').value;
  const price    = parseFloat(document.getElementById('f-price').value);
  const priceHot = parseFloat(document.getElementById('f-price-hot').value);
  const priceCold = parseFloat(document.getElementById('f-price-cold').value);
  const priceBlended = parseFloat(document.getElementById('f-price-blended').value);
  const imageData = document.getElementById('f-image-data').value;
  const available = document.getElementById('f-available').checked;

  const dualPriceCategory = usesThreePrices(category);
  const hasSinglePrice = !isNaN(price);
  const hasDualPrices = !isNaN(priceHot) && !isNaN(priceCold) && !isNaN(priceBlended);

  if (!name || !category || (dualPriceCategory ? !hasDualPrices : !hasSinglePrice)) {
    showToast('Please fill in all required fields.', 'error'); return;
  }

  const resolvedHotPrice = dualPriceCategory ? priceHot : price;
  const resolvedColdPrice = dualPriceCategory ? priceCold : price;
  const resolvedBlendedPrice = dualPriceCategory ? priceBlended : null;

  const now = new Date().toISOString();
  const finalImageData = imageData || '🍵'; // Use emoji fallback if no image provided

  const itemPayload = {
    name,
    category,
    imageUrl: finalImageData || '🍵',
    available,
    updatedAt: now,
  };

  if (dualPriceCategory) {
    itemPayload.priceHot = resolvedHotPrice;
    itemPayload.priceCold = resolvedColdPrice;
    itemPayload.priceBlended = resolvedBlendedPrice;
  } else {
    // Non three-price categories reuse one number across all persisted price columns
    itemPayload.priceHot = price;
    itemPayload.priceCold = price;
    itemPayload.priceBlended = price;
  }

  if (editingId) {
    const item = menuItems.find(i => i.id === editingId);
    // Optimistic update: apply changes locally and show immediately
    const previousState = { ...item };
    Object.assign(item, itemPayload);
    renderMenu();
    closeModal('item-modal');

    saveMenuItemToSupabase(item, false).then(ok => {
      if (ok) {
        showToast(`"${name}" updated successfully.`, 'success');
      } else {
        // Revert on failure
        Object.assign(item, previousState);
        renderMenu();
        showToast('Failed to save menu item. Check the console for the Supabase error.', 'error');
      }
    });
  } else {
    const newId = getNextMenuId();
    const newItem = { id: newId, createdAt: now, ...itemPayload };
    // Optimistic add: show immediately, revert if Supabase fails
    menuItems.push(newItem);
    renderMenu();
    closeModal('item-modal');

    saveMenuItemToSupabase(newItem, true).then(ok => {
      if (ok) {
        showToast(`"${name}" added successfully.`, 'success');
      } else {
        // Remove optimistic item on failure
        menuItems = menuItems.filter(i => i.id !== newId);
        renderMenu();
        showToast('Failed to save menu item. Check the console for the Supabase error.', 'error');
      }
    });
  }
}

// ── Delete ──
function openDeleteModal(id) {
  deletingId = id;
  const item = menuItems.find(i => i.id === id);
  document.getElementById('delete-item-name').textContent = item ? item.name : 'this item';
  openModal('delete-modal');
}
function confirmDelete() {
  if (!deletingId) return;
  const item = menuItems.find(i => i.id === deletingId);
  const itemName = item?.name || 'Item';
  if (item) item.available = false;
  
  deleteMenuItemFromSupabase(deletingId).then(ok => {
    if (ok) {
      showToast(`"${itemName}" archived and removed from customer ordering.`, 'success');
    } else {
      showToast('Failed to archive menu item.', 'error');
      if (item) item.available = true;
    }
    closeModal('delete-modal');
    renderMenu();
  });
}

// ── Clear Form ──
function clearForm() {
  ['f-name','f-category','f-price','f-price-hot','f-price-cold','f-price-blended','f-image-upload','f-image-data'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('f-available').checked = true;
  document.getElementById('image-preview').innerHTML = `<i class="fas fa-camera" style="color:var(--text-muted); font-size:0.9rem;"></i>`;
  syncPriceInputs();
}

// ── Handle Image Upload (Upload to Cloudinary) ──
async function handleImageUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  // Show loading state
  const previewEl = document.getElementById('image-preview');
  previewEl.innerHTML = '<i class="fas fa-spinner fa-spin" style="color:var(--text-muted);"></i>';

  try {
    // Upload directly to Cloudinary
    const cloudinaryUrl = await uploadImageToCloudinary(file);
    
    // Store the URL
    document.getElementById('f-image-data').value = cloudinaryUrl;
    
    // Display optimized preview
    const optimizedUrl = getOptimizedCloudinaryUrl(cloudinaryUrl, { width: 200, height: 200 });
    previewEl.innerHTML = `<img src="${optimizedUrl}" style="width:100%;height:100%;object-fit:cover;" />`;
    
    showToast('Image uploaded to Cloudinary successfully.', 'success');
  } catch (error) {
    console.error('[Image Upload] Error:', error);
    previewEl.innerHTML = '<i class="fas fa-camera" style="color:var(--text-muted); font-size:0.9rem;"></i>';
    showToast('Failed to upload image to Cloudinary.', 'error');
  }
}

// ── Compress Existing Images (Deprecated - Cloudinary handles optimization now) ──
async function compressExistingMenuImages() {
  showToast('With Cloudinary, image optimization happens automatically! No manual compression needed.', 'info');
}


// ── Menu Management hardening overrides ──
let menuCanAdmin = false;
let menuCanStaff = false;
let activeStatusFilter = 'total';
let menuUploadPending = false;
let menuUploadFailed = false;

function escapeMenuHtml(value) {
  return String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

async function requireMenuAccess() {
  const profile = await requireOperationalPageAccess('menu');
  if (!profile) return false;
  const role = String(profile.role || '').toLowerCase();
  menuCanAdmin = role === 'admin' || role === 'owner';
  menuCanStaff = false;
  if (!menuCanAdmin) { window.location.replace(role === 'staff' ? 'staff-ordermanagement.html' : 'Login.html'); return false; }
  document.querySelectorAll('[data-admin-only]').forEach(el => { el.hidden = !menuCanAdmin; });
  return true;
}

document.addEventListener('DOMContentLoaded', async () => {
  createSidebar('menu');
  setHeaderDate();
  try {
    if (!await requireMenuAccess()) return;
    initializeMenu();
  } catch (error) {
    console.error('[Admin Menu]', error);
    showToast('Unable to authorize menu management: ' + error.message, 'error');
  }
});

function normalizeMenuItem(item) {
  const row = { ...item };
  row.imageUrl = row.image_url || row.imageUrl || row.image || '';
  row.createdAt = row.created_at || row.createdAt || null;
  row.updatedAt = row.updated_at || row.updatedAt || null;
  row.available = row.available === true || row.available === 'true' || row.available === 1;
  row.isArchived = row.is_archived === true || row.is_archived === 'true' || row.is_archived === 1;
  row.availableHot = row.available_hot !== false && row.available_hot !== 'false';
  row.availableCold = row.available_cold !== false && row.available_cold !== 'false';
  row.availableBlended = row.available_blended !== false && row.available_blended !== 'false';
  row.priceHot = row.price_hot == null ? null : Number(row.price_hot);
  row.priceCold = row.price_cold == null ? null : Number(row.price_cold);
  row.priceBlended = row.price_blended == null ? null : Number(row.price_blended);
  return row;
}

function normalizeMenuCollection(data) {
  return (Array.isArray(data) ? data : Object.values(data || {})).map(normalizeMenuItem);
}

function initializeMenu() {
  const waitForAuth = () => {
    if (!window.supabaseAuthenticated) { setTimeout(waitForAuth, 200); return; }
    loadData('menu', [], data => {
      menuItems = normalizeMenuCollection(data);
      const params = new URLSearchParams(window.location.search);
      if (params.get('filter') === 'sold-out') { activeStatusFilter = 'sold-out'; activeCategory = 'All'; }
      renderStatusPills();
      renderCategoryFilters();
      renderMenu();
      // Load the category registry so newly created categories appear even with zero menu items.
      loadMenuCategories().catch(error => console.error('[Menu Categories]', error));
      watchData('menu', updated => {
        clearTimeout(realtimeRenderTimeout);
        realtimeRenderTimeout = setTimeout(() => {
          menuItems = normalizeMenuCollection(updated);
          renderStatusPills();
          renderCategoryFilters();
          renderMenu();
        }, 500);
      });
    });
  };
  waitForAuth();
}

function getCategoryOptionsFromData() {
  // Use the category registry, not only categories currently assigned to menu items.
  // This keeps newly created categories visible even before an item is assigned to them.
  const registered = menuCategories
    .filter(category => category && category.is_active !== false && String(category.name || '').trim())
    .map(category => String(category.name).trim());
  const fromItems = menuItems.filter(item => !item.isArchived).map(item => item.category).filter(Boolean);
  const categories = [...new Set([...registered, ...fromItems])];
  const known = CATEGORY_DISPLAY_ORDER.filter(category => categories.includes(category));
  const extra = categories.filter(category => !CATEGORY_DISPLAY_ORDER.includes(category)).sort((a,b) => a.localeCompare(b));
  return [{ value: 'All', label: 'All' }, ...known.concat(extra).map(category => ({ value: category, label: toCategoryLabel(category) }))];
}

function renderStatusPills() {
  const host = document.getElementById('menu-status-pills');
  if (!host) return;
  const active = menuItems.filter(item => !item.isArchived);
  const values = [
    ['total','Total',active.length,'fa-layer-group','green'],
    ['available','Available',active.filter(item => item.available).length,'fa-circle-check','green'],
    ['sold-out','Sold Out',active.filter(item => !item.available).length,'fa-circle-exclamation','gold'],
    ['archived','Archived',menuItems.filter(item => item.isArchived).length,'fa-box-archive','blue']
  ];
  host.innerHTML = values.map(([key,label,count,icon,tone]) =>
    '<button type="button" class="kpi-card ' + tone + ' menu-status-card ' + (activeStatusFilter === key ? 'active' : '') +
    '" aria-pressed="' + (activeStatusFilter === key ? 'true' : 'false') +
    '" onclick="setStatusFilter(\'' + key + '\')"><span class="kpi-icon"><i class="fas ' + icon +
    '"></i></span><span class="kpi-value">' + Number(count || 0) +
    '</span><span class="kpi-label">' + label + '</span></button>'
  ).join('');
}

function setStatusFilter(value) {
  activeStatusFilter = ['total','available','sold-out','archived'].includes(value) ? value : 'total';
  // Status cards filter availability/archive state; category chips remain category-only.
  activeCategory = 'All';
  currentPage = 1;
  renderStatusPills(); renderCategoryFilters(); renderMenu();
}

function renderCategoryFilters() {
  const host = document.getElementById('category-filter');
  const options = getCategoryOptionsFromData();
  if (!options.some(option => option.value === activeCategory)) activeCategory = 'All';
  host.innerHTML = options.map(option =>
    '<button class="filter-chip ' + (option.value === activeCategory ? 'active' : '') +
    '" onclick=\'setCategory(' + JSON.stringify(option.value) + ')\'>' + escapeMenuHtml(option.label) + '</button>'
  ).join('');
}

function setCategory(category) {
  const valid = getCategoryOptionsFromData().some(option => option.value === category);
  activeCategory = valid ? category : 'All';
  activeStatusFilter = 'total';
  currentPage = 1;
  renderStatusPills(); renderCategoryFilters(); renderMenu();
}

function renderPriceLabel(item) {
  if (usesThreePrices(item.category)) {
    const variants = [
      ['Hot',item.priceHot,item.availableHot],
      ['Cold',item.priceCold,item.availableCold],
      ['Blended',item.priceBlended,item.availableBlended]
    ].filter(variant => variant[2] && Number(variant[1]) > 0);
    return '<div class="menu-price-stack">' + variants.map(variant =>
      '<div class="menu-price-line">' + variant[0] + ' RM ' + Number(variant[1]).toFixed(2) + '</div>'
    ).join('') + '</div>';
  }
  const price = item.priceCold ?? item.priceHot ?? item.priceBlended ?? 0;
  return 'RM ' + Number(price).toFixed(2);
}

function renderMenu() {
  const grid = document.getElementById('menu-grid');
  if (!grid) return;
  const search = (document.getElementById('menu-search')?.value || '').toLowerCase();
  const items = menuItems.filter(item => {
    const archived = Boolean(item.isArchived);
    // Archived is a status view of its own. Do not let the default "All"
    // category filter exclude archived records.
    const statusMatch = activeStatusFilter === 'archived' ? archived :
      !archived && (activeStatusFilter === 'sold-out' ? !item.available :
      activeStatusFilter === 'available' ? item.available : true);
    const categoryMatch = activeStatusFilter === 'archived'
      ? (activeCategory === 'All' || activeCategory === 'Archived' || item.category === activeCategory)
      : !archived && (activeCategory === 'All' || item.category === activeCategory);
    const textMatch = String(item.name || '').toLowerCase().includes(search) ||
      String(item.description || '').toLowerCase().includes(search);
    return statusMatch && categoryMatch && textMatch;
  });
  document.getElementById('menu-count').textContent = items.length + ' item' + (items.length === 1 ? '' : 's');
  if (!items.length) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><div class="empty-icon">🍃</div><div class="empty-title">No items found</div><div class="empty-desc">Try another filter or search.</div></div>';
    document.getElementById('pagination-container').style.display = 'none';
    return;
  }
  const totalPages = Math.ceil(items.length / ITEMS_PER_PAGE);
  currentPage = Math.min(Math.max(1,currentPage),totalPages);
  const pageItems = items.slice((currentPage-1)*ITEMS_PER_PAGE,currentPage*ITEMS_PER_PAGE);
  grid.innerHTML = pageItems.map(item => {
    const archived = Boolean(item.isArchived);
    const image = getMenuImageValue(item);
    const imageHtml = image && (/^https?:\/\//i.test(String(image)) || String(image).startsWith('data:image'))
      ? '<img class="lazy-image" data-src="' + escapeMenuHtml(image) + '" alt="' + escapeMenuHtml(item.name) + '" onerror="this.onerror=null;this.replaceWith(document.createTextNode(\'☕\'));" style="width:100%;height:100%;object-fit:cover;">'
      : escapeMenuHtml(image || '☕');
    const variantHtml = usesThreePrices(item.category) && !archived ? '<div class="variant-stock-row">' +
      [['hot','Hot',item.availableHot,item.priceHot],['cold','Cold',item.availableCold,item.priceCold],['blended','Blended',item.availableBlended,item.priceBlended]].map(variant =>
        '<label class="variant-stock"><input type="checkbox" ' + (variant[2]?'checked':'') + (Number(variant[3])>0?'':' disabled title="Add a price before enabling this variant"') +
        ' onchange="toggleVariantAvailability(\'' + item.id + '\',\'' + variant[0] + '\',this.checked)"><span>' + variant[1] + '</span></label>'
      ).join('') + '</div>' : '';
    const adminActions = menuCanAdmin && !archived
      ? '<button class="icon-btn edit" data-id="'+escapeMenuHtml(item.id)+'" onclick="openEditModal(this.dataset.id)" title="Edit"><i class="fas fa-pen"></i></button><button class="icon-btn delete" data-id="'+escapeMenuHtml(item.id)+'" onclick="openDeleteModal(this.dataset.id)" title="Archive"><i class="fas fa-box-archive"></i></button><button class="icon-btn permanent-delete" data-id="'+escapeMenuHtml(item.id)+'" onclick="openPermanentDeleteModal(this.dataset.id)" title="Permanently delete"><i class="fas fa-trash"></i></button>'
      : '';
    const restore = menuCanAdmin && archived
      ? '<button class="btn btn-secondary btn-sm" onclick="restoreMenuItem(\''+item.id+'\')"><i class="fas fa-rotate-left"></i> Restore Item</button>' : '';
    const globalToggle = !archived
      ? '<label class="toggle" style="width:34px;height:19px;" title="'+(item.available?'Mark sold out':'Mark available')+'"><input type="checkbox" '+(item.available?'checked':'')+' onchange="toggleAvailability(\''+item.id+'\',this.checked)"><span class="toggle-slider"></span></label>'
      : '';
    return '<div class="menu-card '+(!item.available||archived?'unavailable':'')+'" id="card-'+escapeMenuHtml(item.id)+'">' +
      '<div class="avail-badge"><span class="badge '+(archived?'badge-muted':item.available?'badge-success':'badge-danger')+'">'+(archived?'Archived':item.available?'Available':'Sold Out')+'</span></div>' +
      '<div class="menu-card-top"><div class="menu-img">'+imageHtml+'</div><div class="menu-info"><div class="menu-name">'+escapeMenuHtml(item.name)+'</div><div class="menu-category">'+escapeMenuHtml(item.category)+'</div></div></div>' +
      (item.description?'<div class="menu-desc">'+escapeMenuHtml(item.description)+'</div>':'') +
      '<div class="menu-price">'+renderPriceLabel(item)+'</div>'+variantHtml +
      '<div class="menu-card-footer"><div class="menu-actions">'+adminActions+'</div><div style="display:flex;align-items:center;gap:8px;">'+globalToggle+restore+'</div></div></div>';
  }).join('');
  if (totalPages > 1) { renderPaginationControls(totalPages); document.getElementById('pagination-container').style.display='flex'; }
  else document.getElementById('pagination-container').style.display='none';
  setupLazyImageLoading();
}

function buildMenuDbPayload(item) {
  return {
    id:item.id,name:item.name,category:item.category,available:Boolean(item.available),
    image_url:item.imageUrl || '🍵',
    price_hot:item.priceHot,price_cold:item.priceCold,price_blended:item.priceBlended,
    available_hot:Boolean(item.availableHot),available_cold:Boolean(item.availableCold),
    available_blended:Boolean(item.availableBlended),is_archived:Boolean(item.isArchived),
    updated_at:new Date().toISOString()
  };
}

async function saveMenuItemToSupabase(item,isNew=false) {
  if (!menuCanAdmin) throw new Error('Only Owner/Admin can add or edit menu details.');
  const {error}=await supabase.from('menu').upsert([buildMenuDbPayload(item)],{onConflict:'id'});
  if(error)throw error;
  return true;
}

async function updateMenuAvailability(id,patch) {
  const allowed=['available','available_hot','available_cold','available_blended'];
  if(Object.keys(patch).some(key=>!allowed.includes(key)))throw new Error('Only availability fields may be changed.');
  const {error}=await supabase.from('menu').update({...patch,updated_at:new Date().toISOString()}).eq('id',id);
  if(error)throw error;
}

async function setMenuArchived(id,archived) {
  if(!menuCanAdmin)throw new Error('Only Owner/Admin can archive or restore menu items.');
  const {error}=await supabase.from('menu').update({is_archived:archived,available:!archived,updated_at:new Date().toISOString()}).eq('id',id);
  if(error)throw error;
}

async function toggleAvailability(id,available) {
  const item=menuItems.find(row=>row.id===id);if(!item||item.isArchived)return;
  const previous=item.available;item.available=available;renderMenu();
  try{await updateMenuAvailability(id,{available});showToast(item.name+' marked '+(available?'available':'sold out')+'.','success');}
  catch(error){item.available=previous;renderMenu();showToast('Availability update failed: '+error.message,'error');}
}

async function toggleVariantAvailability(id,variant,enabled) {
  const item=menuItems.find(row=>row.id===id);if(!item||item.isArchived)return;
  const camel={hot:'availableHot',cold:'availableCold',blended:'availableBlended'};
  const snake={hot:'available_hot',cold:'available_cold',blended:'available_blended'};
  if(!camel[variant])return;
  const field=camel[variant],previous=item[field];item[field]=enabled;renderMenu();
  try{await updateMenuAvailability(id,{[snake[variant]]:enabled});showToast(item.name+' '+variant+' '+(enabled?'available':'sold out')+'.','success');}
  catch(error){item[field]=previous;renderMenu();showToast('Variant update failed: '+error.message,'error');}
}

function openAddModal() {
  if(!menuCanAdmin)return;
  editingId=null;document.getElementById('modal-title').textContent='Add New Item';
  document.getElementById('modal-save-btn').innerHTML='<i class="fas fa-plus"></i> Add Item';
  clearForm();syncPriceInputs();openModal('item-modal');
}

function openEditModal(id) {
  if(!menuCanAdmin)return;
  const item=menuItems.find(row=>row.id===id&&!row.isArchived);if(!item)return;
  editingId=id;document.getElementById('modal-title').textContent='Edit Item';
  document.getElementById('modal-save-btn').innerHTML='<i class="fas fa-check"></i> Save Changes';
  document.getElementById('f-name').value=item.name;
  document.getElementById('f-category').value=item.category;
  document.getElementById('f-price-hot').value=item.priceHot??'';
  document.getElementById('f-price-cold').value=item.priceCold??'';
  document.getElementById('f-price-blended').value=item.priceBlended??'';
  document.getElementById('f-price').value=item.priceCold??item.priceHot??'';
  document.getElementById('f-available').checked=item.available;
  document.getElementById('f-available-hot').checked=item.availableHot;
  document.getElementById('f-available-cold').checked=item.availableCold;
  document.getElementById('f-available-blended').checked=item.availableBlended;
  document.getElementById('f-image-upload').value='';
  const image=getMenuImageValue(item),isImage=/^https?:\/\//i.test(String(image||''))||String(image||'').startsWith('data:image');
  document.getElementById('f-image-data').value=isImage?image:'';
  document.getElementById('image-preview').innerHTML=isImage?'<img src="'+escapeMenuHtml(image)+'" onerror="this.onerror=null;this.replaceWith(document.createTextNode(\'☕\'));" style="width:100%;height:100%;object-fit:cover;">':'☕';
  syncPriceInputs();updateMenuSaveButton();openModal('item-modal');
}

function updateMenuSaveButton() {
  const button=document.getElementById('modal-save-btn');if(!button)return;
  button.disabled=menuUploadPending||menuUploadFailed;
  button.innerHTML=menuUploadPending?'<i class="fas fa-spinner fa-spin"></i> Uploading…':menuUploadFailed?'<i class="fas fa-triangle-exclamation"></i> Upload failed':editingId?'<i class="fas fa-check"></i> Save Changes':'<i class="fas fa-check"></i> Save Item';
}

async function saveItem() {
  if(!menuCanAdmin)return;
  if(menuUploadPending||menuUploadFailed){showToast(menuUploadPending?'Wait for image upload to finish.':'Image upload failed. Please upload again or clear the file.','error');return;}
  const name=document.getElementById('f-name').value.trim();
  const category=document.getElementById('f-category').value;
  const dual=usesThreePrices(category);
  const price=parseFloat(document.getElementById('f-price').value);
  const hot=parseFloat(document.getElementById('f-price-hot').value);
  const cold=parseFloat(document.getElementById('f-price-cold').value);
  const blended=parseFloat(document.getElementById('f-price-blended').value);
  const available=document.getElementById('f-available').checked;
  const availableHot=dual?document.getElementById('f-available-hot').checked:true;
  const availableCold=dual?document.getElementById('f-available-cold').checked:true;
  const availableBlended=dual?document.getElementById('f-available-blended').checked:true;
  const image=document.getElementById('f-image-data').value||'🍵';
  const prices=dual?[[hot,availableHot],[cold,availableCold],[blended,availableBlended]]:[[price,true]];
  if(!name||!category){showToast('Item name and category are required.','error');return;}
  if(prices.some(pair=>pair[1]&&(!Number.isFinite(pair[0])||pair[0]<=0))){showToast('Every enabled variant needs a price above RM 0.00. Disable variants you do not offer.','error');return;}
  if(!prices.some(pair=>pair[1]&&Number.isFinite(pair[0])&&pair[0]>0)){showToast('Enable at least one variant with a price above RM 0.00.','error');return;}
  const now=new Date().toISOString();
  const item={
    id:editingId||getNextMenuId(),name,category,imageUrl:image,available,
    availableHot,availableCold,availableBlended,isArchived:false,
    priceHot:dual?hot:price,priceCold:dual?cold:price,priceBlended:dual?blended:price,
    updatedAt:now,createdAt:editingId?(menuItems.find(row=>row.id===editingId)?.createdAt||now):now
  };
  try{
    await saveMenuItemToSupabase(item,!editingId);
    const index=menuItems.findIndex(row=>row.id===item.id);
    if(index>=0)menuItems[index]=normalizeMenuItem(buildMenuDbPayload(item));else menuItems.push(normalizeMenuItem(buildMenuDbPayload(item)));
    closeModal('item-modal');renderStatusPills();renderCategoryFilters();renderMenu();
    showToast(name+(editingId?' updated.':' added.'),'success');
  }catch(error){console.error('[Menu Save]',error);showToast('Unable to save menu item: '+error.message,'error');}
}

function openDeleteModal(id) {
  if(!menuCanAdmin)return;
  deletingId=id;
  const item=menuItems.find(row=>row.id===id);
  document.getElementById('delete-item-name').textContent=item?item.name:'this item';
  openModal('delete-modal');
}

async function confirmDelete() {
  if(!menuCanAdmin||!deletingId)return;
  const item=menuItems.find(row=>row.id===deletingId);if(!item)return;
  try{
    await setMenuArchived(deletingId,true);
    item.isArchived=true;item.available=false;
    showToast(item.name+' archived. It can be restored later.','success');
  }catch(error){showToast('Unable to archive item: '+error.message,'error');}
  finally{deletingId=null;closeModal('delete-modal');renderStatusPills();renderCategoryFilters();renderMenu();}
}

function openPermanentDeleteModal(id) {
  if(!menuCanAdmin)return;
  deletingId=id;
  const item=menuItems.find(row=>row.id===id);
  document.getElementById('permanent-delete-item-name').textContent=item?item.name:'this item';
  openModal('permanent-delete-modal');
}

async function confirmPermanentDelete() {
  if(!menuCanAdmin||!deletingId)return;
  const id=deletingId;
  const item=menuItems.find(row=>row.id===id);
  if(!item)return;
  const button=document.getElementById('permanent-delete-confirm');
  if(button){button.disabled=true;button.innerHTML='<i class="fas fa-spinner fa-spin"></i> Deleting…';}
  try{
    const {data,error}=await supabase.rpc('admin_delete_menu_item_preserving_history',{p_menu_item_id:id});
    if(error)throw error;
    if(!data||data.deleted!==true)throw new Error('The database did not confirm deletion.');
    menuItems=menuItems.filter(row=>row.id!==id);
    showToast(item.name+' permanently deleted. Historical orders and captured costs were preserved.','success');
  }catch(error){
    console.error('[Admin Menu] Permanent delete failed:',error);
    showToast('Unable to permanently delete item: '+error.message,'error');
  }finally{
    deletingId=null;
    if(button){button.disabled=false;button.innerHTML='<i class="fas fa-trash"></i> Permanently Delete';}
    closeModal('permanent-delete-modal');
    renderStatusPills();renderCategoryFilters();renderMenu();
  }
}

async function restoreMenuItem(id) {
  if(!menuCanAdmin)return;
  const item=menuItems.find(row=>row.id===id&&row.isArchived);if(!item)return;
  try{await setMenuArchived(id,false);item.isArchived=false;item.available=true;showToast(item.name+' restored to active menu.','success');}
  catch(error){showToast('Unable to restore item: '+error.message,'error');}
  renderStatusPills();renderCategoryFilters();renderMenu();
}

function clearForm() {
  ['f-name','f-category','f-price','f-price-hot','f-price-cold','f-price-blended','f-image-upload','f-image-data'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  document.getElementById('f-available').checked=true;
  ['f-available-hot','f-available-cold','f-available-blended'].forEach(id=>{const el=document.getElementById(id);if(el)el.checked=true;});
  document.getElementById('image-preview').textContent='☕';
  menuUploadPending=false;menuUploadFailed=false;updateMenuSaveButton();
  const status=document.getElementById('image-upload-status');if(status)status.textContent='';
  const progress=document.getElementById('image-upload-progress');if(progress)progress.hidden=true;
}

async function handleImageUpload(event) {
  const file=event.target.files&&event.target.files[0];if(!file)return;
  const preview=document.getElementById('image-preview');
  const status=document.getElementById('image-upload-status');
  const hidden=document.getElementById('f-image-data');
  menuUploadPending=true;menuUploadFailed=false;hidden.value='';updateMenuSaveButton();
  const progress=document.getElementById('image-upload-progress');if(progress){progress.hidden=false;progress.value=0;}
  if(status)status.textContent='Uploading…';preview.textContent='Uploading…';
  try{
    const url=await uploadImageToCloudinary(file,percent=>{if(progress)progress.value=percent;if(status)status.textContent='Uploading '+percent+'%';});
    if(!/^https:\/\/res\.cloudinary\.com\//i.test(url))throw new Error('Cloudinary did not return a secure image URL.');
    hidden.value=url;menuUploadFailed=false;
    const img=new Image();img.alt='Menu image preview';img.style='width:100%;height:100%;object-fit:cover;';
    img.onerror=()=>{img.replaceWith(document.createTextNode('☕'));hidden.value='';menuUploadFailed=true;updateMenuSaveButton();if(status)status.textContent='Image failed to load. Upload another image.';};
    img.onload=()=>{if(status)status.textContent='Image uploaded successfully.';};
    img.src=getOptimizedCloudinaryUrl(url,{width:200,height:200});preview.replaceChildren(img);
    showToast('Image uploaded successfully.','success');
  }catch(error){menuUploadFailed=true;hidden.value='';preview.textContent='☕';if(status)status.textContent=error.message;showToast(error.message,'error');}
  finally{menuUploadPending=false;if(progress)progress.hidden=true;updateMenuSaveButton();}
}


// Final menu UI state helpers.
function setCategory(category){
  activeCategory=category;
  activeStatusFilter=category==='Archived'?'archived':'total';
  currentPage=1;
  renderStatusPills();
  renderCategoryFilters();
  renderMenu();
}
function clearForm(){
  ['f-name','f-category','f-price','f-price-hot','f-price-cold','f-price-blended','f-image-upload','f-image-data'].forEach(id=>{
    const input=document.getElementById(id);if(input)input.value='';
  });
  document.getElementById('f-available').checked=true;
  ['f-available-hot','f-available-cold','f-available-blended'].forEach(id=>{
    const input=document.getElementById(id);if(input)input.checked=true;
  });
  document.getElementById('image-preview').textContent='☕';
  menuUploadPending=false;menuUploadFailed=false;updateMenuSaveButton();
  const status=document.getElementById('image-upload-status');if(status)status.textContent='';
  const progress=document.getElementById('image-upload-progress');if(progress)progress.hidden=true;
  syncPriceInputs();
}
function nextPage(){
  const search=(document.getElementById('menu-search')?.value||'').toLowerCase();
  const items=menuItems.filter(item=>{
    const archived=Boolean(item.isArchived);
    const status=activeStatusFilter==='archived'?archived:!archived&&(activeStatusFilter==='sold-out'?!item.available:activeStatusFilter==='available'?item.available:true);
    const category=activeCategory==='Archived'?archived:!archived&&(activeCategory==='All'||item.category===activeCategory);
    const text=String(item.name||'').toLowerCase().includes(search)||String(item.description||'').toLowerCase().includes(search);
    return status&&category&&text;
  });
  const pages=Math.ceil(items.length/ITEMS_PER_PAGE);
  if(currentPage<pages){currentPage++;renderMenu();window.scrollTo(0,0);}
}

function clearMenuImage(){
  if(menuUploadPending)return;
  document.getElementById('f-image-data').value='';
  document.getElementById('f-image-upload').value='';
  document.getElementById('image-preview').textContent='☕';
  menuUploadFailed=false;menuUploadPending=false;
  const status=document.getElementById('image-upload-status');if(status)status.textContent='Using default image.';
  updateMenuSaveButton();
}
