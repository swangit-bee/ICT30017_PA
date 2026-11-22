// ── M Coffee Admin — Menu Management JS ──

let menuItems = [];
let menuCategories = [];
let editingId = null;
let deletingId = null;
let activeCategory = 'All';
let currentPage = 1;
const ITEMS_PER_PAGE = 12;
let imageObserver = null;
let realtimeRenderTimeout = null;

const CATEGORY_DISPLAY_ORDER = ['Coffee', 'Non-Coffee', 'Tea', 'Smoothies', 'Add On'];

function toCategoryLabel(category) {
  return category === 'Non-Coffee' ? 'Non Coffee' : category;
}

function getCategoryOptionsFromData() {
  const activeNames = menuCategories
    .filter(category => category.is_active !== false)
    .map(category => category.name)
    .filter(Boolean);

  const fallbackNames = [...new Set(menuItems.map(item => item.category).filter(Boolean))];
  const names = activeNames.length ? activeNames : fallbackNames;
  const categories = [...names].sort((a, b) => {
    const left = menuCategories.find(category => category.name === a)?.display_order ?? 100;
    const right = menuCategories.find(category => category.name === b)?.display_order ?? 100;
    return left - right || a.localeCompare(b);
  });

  return [{ value: 'All', label: 'All' }, ...categories.map(name => ({
    value: name,
    label: toCategoryLabel(name)
  }))];
}

function escapeCategoryHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function loadMenuCategories() {
  const { data, error } = await supabase
    .from('menu_categories')
    .select('*')
    .order('display_order', { ascending: true })
    .order('name', { ascending: true });

  if (error) throw error;

  menuCategories = data || [];
  populateMenuCategorySelect();
  renderCategoryFilters();
  renderCategoryManagerList();
  return menuCategories;
}

function populateMenuCategorySelect() {
  const select = document.getElementById('f-category');
  if (!select) return;

  const previousValue = select.value;
  const activeCategories = menuCategories.filter(category => category.is_active !== false);
  const categories = activeCategories.length
    ? activeCategories
    : [...new Set(menuItems.map(item => item.category).filter(Boolean))]
        .map(name => ({ name }));

  select.innerHTML = '<option value="">Select category</option>' + categories.map(category =>
    '<option value="' + escapeCategoryHtml(category.name) + '">' +
      escapeCategoryHtml(toCategoryLabel(category.name)) +
    '</option>'
  ).join('');

  if (categories.some(category => category.name === previousValue)) {
    select.value = previousValue;
  }
}

function renderCategoryManagerList() {
  const container = document.getElementById('category-manager-list');
  if (!container) return;

  if (!menuCategories.length) {
    container.innerHTML = '<div class="empty-state">No categories found yet.</div>';
    return;
  }

  container.innerHTML = menuCategories.map(category => {
    const itemCount = menuItems.filter(item => item.category === category.name).length;
    const active = category.is_active !== false;
    const isSystem = category.is_system === true;
    return `
      <div class="category-manager-row">
        <div>
          <div class="category-manager-name">${escapeCategoryHtml(category.name)}</div>
          <div class="category-manager-meta">${itemCount} menu item${itemCount === 1 ? '' : 's'}${isSystem ? ' · Built-in category' : ''}</div>
        </div>
        <div class="category-manager-actions">
          <span class="category-status ${active ? '' : 'inactive'}">${active ? 'Active' : 'Inactive'}</span>
          ${isSystem
            ? '<span class="category-status system" title="This category is linked to existing pricing or customisation logic">System</span>'
            : `
              <button type="button" class="btn btn-secondary" data-category-action="rename" data-category-id="${escapeCategoryHtml(category.id)}">Rename</button>
              <button type="button" class="btn btn-secondary" data-category-action="toggle" data-category-id="${escapeCategoryHtml(category.id)}">${active ? 'Deactivate' : 'Activate'}</button>
            `}
        </div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('[data-category-action]').forEach(button => {
    button.addEventListener('click', () => {
      const id = Number(button.dataset.categoryId);
      if (button.dataset.categoryAction === 'rename') renameMenuCategory(id);
      if (button.dataset.categoryAction === 'toggle') toggleMenuCategoryStatus(id);
    });
  });
}

function setCategoryManagerMessage(message, isError = false) {
  const messageEl = document.getElementById('category-manager-message');
  if (!messageEl) return;
  messageEl.textContent = message || '';
  messageEl.style.color = isError ? 'var(--danger)' : 'var(--text-secondary)';
}

async function openCategoryManager() {
  openModal('category-modal');
  setCategoryManagerMessage('Loading categories...');
  try {
    await loadMenuCategories();
    setCategoryManagerMessage('');
  } catch (error) {
    console.error('[Menu Categories] Failed to load:', error);
    setCategoryManagerMessage('Unable to load categories: ' + error.message, true);
  }
}

async function createMenuCategory() {
  const input = document.getElementById('new-category-name');
  const name = String(input?.value || '').trim().replace(/\s+/g, ' ');
  if (!name) {
    setCategoryManagerMessage('Enter a category name first.', true);
    return;
  }

  if (menuCategories.some(category => category.name.toLowerCase() === name.toLowerCase())) {
    setCategoryManagerMessage('A category with this name already exists.', true);
    return;
  }

  const displayOrder = menuCategories.reduce((max, category) =>
    Math.max(max, Number(category.display_order) || 0), 0) + 10;

  try {
    const { error } = await supabase.from('menu_categories').insert([{
      name,
      display_order: displayOrder,
      created_by: window.currentUser?.id || null
    }]);
    if (error) throw error;

    if (input) input.value = '';
    await loadMenuCategories();
    setCategoryManagerMessage('Category added successfully.');
    showToast(`"${name}" category added.`, 'success');
  } catch (error) {
    console.error('[Menu Categories] Create failed:', error);
    setCategoryManagerMessage(error.message || 'Unable to add category.', true);
  }
}

async function renameMenuCategory(id) {
  const category = menuCategories.find(item => Number(item.id) === Number(id));
  if (!category) return;

  const requestedName = window.prompt('Enter the new category name:', category.name);
  if (requestedName === null) return;
  const name = requestedName.trim().replace(/\s+/g, ' ');
  if (!name) {
    setCategoryManagerMessage('Category name cannot be empty.', true);
    return;
  }
  if (name.toLowerCase() === category.name.toLowerCase()) return;
  if (menuCategories.some(item => item.id !== category.id && item.name.toLowerCase() === name.toLowerCase())) {
    setCategoryManagerMessage('A category with this name already exists.', true);
    return;
  }

  try {
    const { error } = await supabase.from('menu_categories').update({ name }).eq('id', id);
    if (error) throw error;
    await loadMenuCategories();
    await refreshAdminMenuItems();
    setCategoryManagerMessage('Category renamed. Menu items were updated automatically.');
    showToast('Category renamed successfully.', 'success');
  } catch (error) {
    console.error('[Menu Categories] Rename failed:', error);
    setCategoryManagerMessage(error.message || 'Unable to rename category.', true);
  }
}

async function toggleMenuCategoryStatus(id) {
  const category = menuCategories.find(item => Number(item.id) === Number(id));
  if (!category) return;

  const nextActive = category.is_active === false;
  try {
    const { error } = await supabase.from('menu_categories')
      .update({ is_active: nextActive })
      .eq('id', id);
    if (error) throw error;

    await loadMenuCategories();
    setCategoryManagerMessage(nextActive ? 'Category activated.' : 'Category deactivated.');
    showToast(nextActive ? 'Category activated.' : 'Category deactivated.', 'success');
  } catch (error) {
    console.error('[Menu Categories] Status update failed:', error);
    setCategoryManagerMessage(error.message || 'Unable to change category status.', true);
  }
}

async function refreshAdminMenuItems() {
  const { data, error } = await supabase.from('menu').select('*');
  if (error) throw error;
  menuItems = normalizeMenuCollection(data);
  renderCategoryFilters();
  renderCategoryManagerList();
  renderMenu();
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
  const allItems = data || MOCK.menuItems;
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
    const { error } = await supabase.from('menu').delete().eq('id', itemId);
    if (error) throw error;
    console.info('[Supabase] ✓ Menu item deleted:', itemId);
    return true;
  } catch (error) {
    console.error('[Supabase] Error deleting menu item:', error.message);
    return false;
  }
}

// Verify the real Supabase session and employee role before allowing menu writes.
async function requireAdminMenuAccess() {
  if (window.supabaseAuthReady) {
    await window.supabaseAuthReady;
  }

  const client = window.supabaseClient || window.supabase;
  if (!client?.auth) {
    throw new Error('Supabase authentication is unavailable. Reload the page and sign in again.');
  }

  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;

  const session = sessionData?.session;
  if (!session?.user) {
    window.supabaseAuthenticated = false;
    window.currentUser = null;
    throw new Error('Your admin session has expired. Please sign in again.');
  }

  // Always verify the role against the database. Do not trust cached role data.
  const { data: employee, error: employeeError } = await client
    .from('employees')
    .select('role, status')
    .eq('auth_id', session.user.id)
    .maybeSingle();

  if (employeeError) throw employeeError;

  if (
    String(employee?.role || '').toLowerCase() !== 'admin'
    || String(employee?.status || '').toLowerCase() !== 'active'
  ) {
    throw new Error('This account does not have active admin access to Menu Management.');
  }

  window.currentUser = { ...session.user, role: 'admin' };
  window.supabaseAuthenticated = true;
  return session.user;
}

// Initialize menu and shared category data only after real admin authorization.
async function initializeMenu() {
  createSidebar('menu');
  setHeaderDate();

  try {
    await requireAdminMenuAccess();
  } catch (error) {
    console.error('[Menu] Admin authorization failed:', error);
    showToast(error.message || 'Admin authorization failed. Please sign in again.', 'error');
    if (!window.supabaseClient?.auth || !(await window.supabaseClient.auth.getSession()).data?.session) {
      window.location.href = 'Login.html';
    }
    return;
  }

  console.info('[Menu] ✓ Admin verified. Loading menu and categories from Supabase...');
  loadData('menu', MOCK.menuItems, async data => {
      menuItems = normalizeMenuCollection(data);
      console.info(`[Menu] ✓ Menu loaded: ${menuItems.length} items`);

      try {
        await loadMenuCategories();
      } catch (error) {
        console.error('[Menu Categories] Initial load failed:', error);
        populateMenuCategorySelect();
      }

      renderCategoryFilters();
      renderMenu();

      watchData('menu', data => {
        menuItems = normalizeMenuCollection(data);
        clearTimeout(realtimeRenderTimeout);
        realtimeRenderTimeout = setTimeout(() => {
          renderCategoryFilters();
          renderCategoryManagerList();
          renderMenu();
        }, 500);
      });

      watchData('menu_categories', data => {
        menuCategories = (data || []).sort((a, b) =>
          (Number(a.display_order) || 0) - (Number(b.display_order) || 0)
          || String(a.name).localeCompare(String(b.name))
        );
        populateMenuCategorySelect();
        renderCategoryFilters();
        renderCategoryManagerList();
      });
  });
}

document.addEventListener('DOMContentLoaded', initializeMenu);

// ── Category Filter Chips ──
function renderCategoryFilters() {
  const container = document.getElementById('category-filter');
  const categoryOptions = getCategoryOptionsFromData();
  if (!categoryOptions.some(cat => cat.value === activeCategory)) {
    activeCategory = 'All';
  }

  container.innerHTML = categoryOptions.map(cat => `
    <button class="filter-chip ${cat.value === activeCategory ? 'active' : ''}"
            data-category="${escapeCategoryHtml(cat.value)}">${escapeCategoryHtml(cat.label)}</button>
  `).join('');

  container.querySelectorAll('[data-category]').forEach(button => {
    button.addEventListener('click', () => setCategory(button.dataset.category));
  });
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
    document.getElementById('pagination-container').style.display = 'none';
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
          <div class="menu-category">${escapeCategoryHtml(item.category || '')}</div>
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

  // Show/hide pagination controls
  if (totalPages > 1) {
    renderPaginationControls(totalPages);
    document.getElementById('pagination-container').style.display = 'flex';
  } else {
    document.getElementById('pagination-container').style.display = 'none';
  }

  // Setup lazy-loading for images
  setupLazyImageLoading();
}

function renderPaginationControls(totalPages) {
  document.getElementById('pagination-info').textContent = `Page ${currentPage} of ${totalPages}`;
  document.getElementById('pagination-prev').disabled = currentPage === 1;
  document.getElementById('pagination-next').disabled = currentPage === totalPages;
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
  menuItems = menuItems.filter(i => i.id !== deletingId);
  
  deleteMenuItemFromSupabase(deletingId).then(ok => {
    if (ok) {
      showToast(`"${itemName}" deleted successfully.`, 'success');
    } else {
      showToast('Failed to delete menu item.', 'error');
      // Restore item if delete failed
      if (item) menuItems.push(item);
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
