// ── M Coffee Admin — Menu Management JS ──

let menuItems = [];
let editingId = null;
let deletingId = null;
let activeCategory = 'All';

const CATEGORIES = ['All', 'Hot Drinks', 'Cold Drinks', 'Pastries & Snacks'];

function persistMenu(successMsg, errorMsg) {
  const menuObj = {};
  menuItems.forEach(item => { menuObj[item.id] = item; });
  setFirebaseData('menu', menuObj, ok => {
    if (ok) showToast(successMsg, 'success');
    else showToast(errorMsg, 'error');
  });
}

document.addEventListener('DOMContentLoaded', () => {
  createSidebar('menu');
  setHeaderDate();
  
  // Load menu from Firebase
  loadFirebaseData('menu', MOCK.menuItems, () => {
    const allItems = window.DATA.menu || MOCK.menuItems;
    menuItems = Array.isArray(allItems) ? allItems : Object.values(allItems || {});
    renderCategoryFilters();
    renderMenu();

    // Watch for realtime changes
    watchFirebaseData('menu', data => {
      const updated = data || MOCK.menuItems;
      menuItems = Array.isArray(updated) ? updated : Object.values(updated || {});
      renderCategoryFilters();
      renderMenu();
    });
  });
});

// ── Category Filter Chips ──
function renderCategoryFilters() {
  const container = document.getElementById('category-filter');
  container.innerHTML = CATEGORIES.map(cat => `
    <button class="filter-chip ${cat === activeCategory ? 'active' : ''}"
            onclick="setCategory('${cat}')">${cat}</button>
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
    const matchSearch = item.name.toLowerCase().includes(search) || item.description.toLowerCase().includes(search);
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
      <div class="menu-desc">${item.description}</div>
      <div class="menu-card-footer">
        <div class="menu-price">RM ${item.price.toFixed(2)}</div>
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

// ── Toggle Availability ──
function toggleAvailability(id, available) {
  const item = menuItems.find(i => i.id === id);
  if (!item) return;
  item.available = available;
  persistMenu(
    `"${item.name}" marked as ${available ? 'available' : 'sold out'}.`,
    'Failed to update availability.'
  );
  renderMenu();
}

// ── Add Modal ──
function openAddModal() {
  editingId = null;
  document.getElementById('modal-title').textContent = 'Add New Item';
  document.getElementById('modal-save-btn').innerHTML = '<i class="fas fa-plus"></i> Add Item';
  clearForm();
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
  document.getElementById('f-price').value     = item.price;
  document.getElementById('f-desc').value      = item.description;
  document.getElementById('f-available').checked = item.available;

  document.getElementById('f-image-upload').value = '';
  const isImage = item.image && (item.image.startsWith('http') || item.image.startsWith('data:image'));
  document.getElementById('f-image-data').value = isImage ? item.image : '';
  document.getElementById('image-preview').innerHTML = isImage 
    ? `<img src="${item.image}" style="width:100%;height:100%;object-fit:cover;" />` 
    : `<i class="fas fa-camera" style="color:var(--text-muted); font-size:0.9rem;"></i>`;

  openModal('item-modal');
}

// ── Save Item (Add or Edit) ──
function saveItem() {
  const name     = document.getElementById('f-name').value.trim();
  const category = document.getElementById('f-category').value;
  const price    = parseFloat(document.getElementById('f-price').value);
  const imageData= document.getElementById('f-image-data').value;
  const desc     = document.getElementById('f-desc').value.trim();
  const available = document.getElementById('f-available').checked;

  if (!name || !category || isNaN(price)) {
    showToast('Please fill in all required fields.', 'error'); return;
  }

  if (editingId) {
    const item = menuItems.find(i => i.id === editingId);
    Object.assign(item, { name, category, price, image: imageData || item.image, description: desc, available });
  } else {
    const newId = 'M' + String(menuItems.length + 1).padStart(3, '0');
    menuItems.push({ id: newId, name, category, price, image: imageData || '<i class="fas fa-camera"></i>', description: desc, available });
  }
  persistMenu(`"${name}" saved successfully.`, 'Failed to save menu item.');
  closeModal('item-modal');
  renderMenu();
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
  menuItems = menuItems.filter(i => i.id !== deletingId);
  persistMenu(`"${item?.name}" deleted.`, 'Failed to delete menu item.');
  closeModal('delete-modal');
  renderMenu();
}

// ── Clear Form ──
function clearForm() {
  ['f-name','f-category','f-price','f-desc','f-image-upload','f-image-data'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('f-available').checked = true;
  document.getElementById('image-preview').innerHTML = `<i class="fas fa-camera" style="color:var(--text-muted); font-size:0.9rem;"></i>`;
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
