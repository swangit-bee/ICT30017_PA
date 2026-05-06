// ── M Coffee Admin — Menu Management JS ──

let menuItems = [];
let editingId = null;
let deletingId = null;
let activeCategory = 'All';

const CATEGORY_OPTIONS = [
  { value: 'All', label: 'All' },
  { value: 'Coffee', label: 'Coffee' },
  { value: 'Non-Coffee', label: 'Non Coffee' },
  { value: 'Tea', label: 'Tea' },
  { value: 'Ice Blended', label: 'Ice Blended' },
  { value: 'Smoothies', label: 'Smoothies' },
  { value: 'Add On', label: 'Add On' },
];

// Save a single item to Firebase
function saveItemToFirebase(item, callback) {
  if (!window.firebaseAuthenticated) {
    console.warn('Not authenticated yet, retrying...');
    setTimeout(() => saveItemToFirebase(item, callback), 300);
    return;
  }
  
  updateFirebaseData(`menu/${item.id}`, item, ok => {
    if (callback) callback(ok);
  });
}

// Delete a single item from Firebase
function deleteItemFromFirebase(itemId, callback) {
  if (!window.firebaseAuthenticated) {
    console.warn('Not authenticated yet, retrying...');
    setTimeout(() => deleteItemFromFirebase(itemId, callback), 300);
    return;
  }
  
  removeFirebaseData(`menu/${itemId}`, ok => {
    if (callback) callback(ok);
  });
}

// Initialize menu data from Firebase
function initializeMenu() {
  const checkAuthAndLoad = () => {
    if (!window.firebaseReady) {
      console.info('Firebase not ready yet, retrying...');
      setTimeout(checkAuthAndLoad, 200);
      return;
    }
    
    if (!window.firebaseAuthenticated) {
      console.info('Waiting for authentication...');
      setTimeout(checkAuthAndLoad, 200);
      return;
    }
    
    console.info('✓ Authenticated. Loading menu...');
    loadFirebaseData('menu', MOCK.menuItems, (data) => {
      const allItems = data || MOCK.menuItems;
      menuItems = Array.isArray(allItems) ? allItems : Object.values(allItems || {});
      console.info(`✓ Menu loaded: ${menuItems.length} items`);
      renderCategoryFilters();
      renderMenu();

      // Watch for real-time changes AFTER initial load
      watchFirebaseData('menu', (data) => {
        const updated = data || MOCK.menuItems;
        menuItems = Array.isArray(updated) ? updated : Object.values(updated || {});
        console.info('📡 Menu updated from Firebase');
        renderCategoryFilters();
        renderMenu();
      });
    });
  };
  
  checkAuthAndLoad();
}

document.addEventListener('DOMContentLoaded', () => {
  createSidebar('menu');
  setHeaderDate();
  initializeMenu();
});

// ── Category Filter Chips ──
function renderCategoryFilters() {
  const container = document.getElementById('category-filter');
  container.innerHTML = CATEGORY_OPTIONS.map(cat => `
    <button class="filter-chip ${cat.value === activeCategory ? 'active' : ''}"
            onclick="setCategory(${JSON.stringify(cat.value)})">${cat.label}</button>
  `).join('');
}

function setCategory(cat) {
  activeCategory = cat;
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

  document.getElementById('menu-count').textContent = `${items.length} item${items.length !== 1 ? 's' : ''}`;

  if (items.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="empty-icon">🍃</div><div class="empty-title">No items found</div><div class="empty-desc">Try a different search or category filter.</div></div>`;
    return;
  }

  grid.innerHTML = items.map(item => `
    <div class="menu-card ${item.available ? '' : 'unavailable'}" id="card-${item.id}">
      <div class="avail-badge">
        <span class="badge ${item.available ? 'badge-success' : 'badge-danger'}">
          ${item.available ? 'Available' : 'Sold Out'}
        </span>
      </div>
      <div class="menu-card-top">
        <div class="menu-img">
          ${item.image && (item.image.startsWith('http') || item.image.startsWith('data:image')) ? `<img src="${item.image}" alt="Drink">` : (item.image || '<i class="fas fa-camera"></i>')}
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
}

function filterMenu() { renderMenu(); }

function usesDualPrices(category) {
  return ['Coffee', 'Non-Coffee', 'Tea'].includes(category);
}

function syncPriceInputs() {
  const category = document.getElementById('f-category').value;
  const dual = usesDualPrices(category);
  document.getElementById('single-price-row').style.display = dual ? 'none' : 'block';
  document.getElementById('dual-price-row').style.display = dual ? 'block' : 'none';

  if (dual) {
    if (document.getElementById('f-price-hot').value === '' && document.getElementById('f-price').value) {
      document.getElementById('f-price-hot').value = document.getElementById('f-price').value;
    }
    if (document.getElementById('f-price-cold').value === '' && document.getElementById('f-price').value) {
      document.getElementById('f-price-cold').value = document.getElementById('f-price').value;
    }
  } else {
    const fallback = document.getElementById('f-price-hot').value || document.getElementById('f-price-cold').value || document.getElementById('f-price').value;
    if (fallback && document.getElementById('f-price').value === '') {
      document.getElementById('f-price').value = fallback;
    }
  }
}

function renderPriceLabel(item) {
  if (item.priceHot != null || item.priceCold != null) {
    const hot = item.priceHot != null ? Number(item.priceHot).toFixed(2) : '—';
    const cold = item.priceCold != null ? Number(item.priceCold).toFixed(2) : '—';
    return `<div class="menu-price-stack"><div class="menu-price-line">Hot RM ${hot}</div><div class="menu-price-line">Cold RM ${cold}</div></div>`;
  }

  const price = Number(item.price || 0).toFixed(2);
  return `RM ${price}`;
}

function getNextMenuId() {
  const usedNumbers = menuItems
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
  saveItemToFirebase(item, ok => {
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
  if (usesDualPrices(item.category)) {
    document.getElementById('f-price-hot').value = item.priceHot != null ? item.priceHot : (item.price != null ? item.price : '');
    document.getElementById('f-price-cold').value = item.priceCold != null ? item.priceCold : (item.price != null ? item.price : '');
    document.getElementById('f-price').value = '';
  } else {
    document.getElementById('f-price').value     = item.price;
    document.getElementById('f-price-hot').value = '';
    document.getElementById('f-price-cold').value = '';
  }
  document.getElementById('f-available').checked = item.available;

  document.getElementById('f-image-upload').value = '';
  const isImage = item.image && (item.image.startsWith('http') || item.image.startsWith('data:image'));
  document.getElementById('f-image-data').value = isImage ? item.image : '';
  document.getElementById('image-preview').innerHTML = isImage 
    ? `<img src="${item.image}" style="width:100%;height:100%;object-fit:cover;" />` 
    : `<i class="fas fa-camera" style="color:var(--text-muted); font-size:0.9rem;"></i>`;

  syncPriceInputs();
  openModal('item-modal');
}

// ── Save Item (Add or Edit) ──
function saveItem() {
  const name     = document.getElementById('f-name').value.trim();
  const category = document.getElementById('f-category').value;
  const price    = parseFloat(document.getElementById('f-price').value);
  const priceHot = parseFloat(document.getElementById('f-price-hot').value);
  const priceCold = parseFloat(document.getElementById('f-price-cold').value);
  const imageData= document.getElementById('f-image-data').value;
  const available = document.getElementById('f-available').checked;

  const dualPriceCategory = usesDualPrices(category);
  const hasSinglePrice = !isNaN(price);
  const hasDualPrices = !isNaN(priceHot) && !isNaN(priceCold);

  if (!name || !category || (dualPriceCategory ? !hasDualPrices : !hasSinglePrice)) {
    showToast('Please fill in all required fields.', 'error'); return;
  }

  const itemPayload = {
    name,
    category,
    image: imageData || '<i class="fas fa-camera"></i>',
    available,
  };

  if (dualPriceCategory) {
    itemPayload.priceHot = priceHot;
    itemPayload.priceCold = priceCold;
    itemPayload.price = priceHot;
    delete itemPayload.description;
  } else {
    itemPayload.price = price;
  }

  if (editingId) {
    const item = menuItems.find(i => i.id === editingId);
    Object.assign(item, itemPayload);
    saveItemToFirebase(item, ok => {
      if (ok) {
        showToast(`"${name}" updated successfully.`, 'success');
        closeModal('item-modal');
        renderMenu();
      } else {
        showToast('Failed to save menu item.', 'error');
      }
    });
  } else {
    const newId = getNextMenuId();
    const newItem = { id: newId, ...itemPayload };
    menuItems.push(newItem);
    saveItemToFirebase(newItem, ok => {
      if (ok) {
        showToast(`"${name}" added successfully.`, 'success');
        closeModal('item-modal');
        renderMenu();
      } else {
        showToast('Failed to save menu item.', 'error');
        menuItems = menuItems.filter(i => i.id !== newId);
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
  
  deleteItemFromFirebase(deletingId, ok => {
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
  ['f-name','f-category','f-price','f-price-hot','f-price-cold','f-image-upload','f-image-data'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('f-available').checked = true;
  document.getElementById('image-preview').innerHTML = `<i class="fas fa-camera" style="color:var(--text-muted); font-size:0.9rem;"></i>`;
  syncPriceInputs();
}

// ── Handle Image Upload ──
function handleImageUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    const dataUrl = e.target.result;
    document.getElementById('f-image-data').value = dataUrl;
    document.getElementById('image-preview').innerHTML = `<img src="${dataUrl}" style="width:100%;height:100%;object-fit:cover;" />`;
  };
  reader.readAsDataURL(file);
}
