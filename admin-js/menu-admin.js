// ── M Coffee Admin — Menu Management JS ──

let menuItems = [];
let editingId = null;
let deletingId = null;
let activeCategory = 'All';
let currentPage = 1;
const ITEMS_PER_PAGE = 12;
let imageObserver = null;
let realtimeRenderTimeout = null;

const CATEGORY_OPTIONS = [
  { value: 'All', label: 'All' },
  { value: 'Coffee', label: 'Coffee' },
  { value: 'Non-Coffee', label: 'Non Coffee' },
  { value: 'Tea', label: 'Tea' },
  { value: 'Ice Blended', label: 'Ice Blended' },
  { value: 'Smoothies', label: 'Smoothies' },
  { value: 'Add On', label: 'Add On' },
];

function getMenuImageValue(item) {
  return item.imageUrl || item.image || '';
}

function normalizeMenuItem(item) {
  const normalized = { ...item };
  if (!normalized.imageUrl && normalized.image) {
    normalized.imageUrl = normalized.image;
  }
  delete normalized.image;
  normalized.available = Boolean(normalized.available);
  if (normalized.price != null) normalized.price = Number(normalized.price);
  if (normalized.priceHot != null) normalized.priceHot = Number(normalized.priceHot);
  if (normalized.priceCold != null) normalized.priceCold = Number(normalized.priceCold);
  return normalized;
}

function normalizeMenuCollection(data) {
  const allItems = data || MOCK.menuItems;
  const list = Array.isArray(allItems) ? allItems : Object.values(allItems || {});
  return list.map(normalizeMenuItem);
}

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
      menuItems = normalizeMenuCollection(data);
      console.info(`✓ Menu loaded: ${menuItems.length} items`);
      renderCategoryFilters();
      renderMenu();

      // Watch for real-time changes AFTER initial load (debounced to prevent excessive re-renders)
      watchFirebaseData('menu', (data) => {
        menuItems = normalizeMenuCollection(data);
        console.info('📡 Menu updated from Firebase (debounced)');
        
        // Debounce: only re-render after 500ms with no new updates
        clearTimeout(realtimeRenderTimeout);
        realtimeRenderTimeout = setTimeout(() => {
          renderCategoryFilters();
          renderMenu();
        }, 500);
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

function saveItemToFirebaseAsync(item) {
  return new Promise(resolve => {
    saveItemToFirebase(item, ok => resolve(ok));
  });
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function compressImageDataUrl(dataUrl, maxWidth = 900, maxHeight = 900, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let { width, height } = img;

      const scale = Math.min(maxWidth / width, maxHeight / height, 1);
      width = Math.round(width * scale);
      height = Math.round(height * scale);

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable.'));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      const output = canvas.toDataURL('image/jpeg', quality);
      resolve(output);
    };
    img.onerror = () => reject(new Error('Failed to process image.'));
    img.src = dataUrl;
  });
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
  item.updatedAt = new Date().toISOString();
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
  const imageData= document.getElementById('f-image-data').value;
  const available = document.getElementById('f-available').checked;

  const dualPriceCategory = usesDualPrices(category);
  const hasSinglePrice = !isNaN(price);
  const hasDualPrices = !isNaN(priceHot) && !isNaN(priceCold);

  if (!name || !category || (dualPriceCategory ? !hasDualPrices : !hasSinglePrice)) {
    showToast('Please fill in all required fields.', 'error'); return;
  }

  const now = new Date().toISOString();
  let finalImageData = imageData;
  if (finalImageData && String(finalImageData).startsWith('data:image/')) {
    try {
      finalImageData = await compressImageDataUrl(finalImageData, 900, 900, 0.75);
    } catch (error) {
      console.warn('Image compression failed, using original image data:', error);
    }
  }

  const itemPayload = {
    name,
    category,
    imageUrl: finalImageData || '<i class="fas fa-camera"></i>',
    available,
    updatedAt: now,
  };

  if (dualPriceCategory) {
    itemPayload.priceHot = priceHot;
    itemPayload.priceCold = priceCold;
    itemPayload.price = priceHot;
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
    const newItem = { id: newId, createdAt: now, ...itemPayload };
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
async function handleImageUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const originalDataUrl = await loadImageFromFile(file);
    const compressedDataUrl = await compressImageDataUrl(originalDataUrl, 900, 900, 0.75);
    document.getElementById('f-image-data').value = compressedDataUrl;
    document.getElementById('image-preview').innerHTML = `<img src="${compressedDataUrl}" style="width:100%;height:100%;object-fit:cover;" />`;
  } catch (error) {
    console.error('Image upload/compression failed:', error);
    showToast('Could not process image. Please try a smaller file.', 'error');
  }
}

// ── Compress Existing Firebase Images ──
async function compressExistingMenuImages() {
  const imageItems = menuItems.filter(item => String(getMenuImageValue(item)).startsWith('data:image'));

  if (imageItems.length === 0) {
    showToast('No Base64 menu images found to compress.', 'info');
    return;
  }

  if (!confirm(`Compress ${imageItems.length} existing menu image(s) now? This keeps the same image but reduces the file size.`)) {
    return;
  }

  let compressedCount = 0;
  let skippedCount = 0;

  for (const item of imageItems) {
    const originalImage = getMenuImageValue(item);

    try {
      const compressedImage = await compressImageDataUrl(originalImage, 900, 900, 0.75);
      if (compressedImage.length >= originalImage.length) {
        skippedCount += 1;
        continue;
      }

      item.imageUrl = compressedImage;
      item.updatedAt = new Date().toISOString();
      const ok = await saveItemToFirebaseAsync(item);
      if (ok) compressedCount += 1;
      else skippedCount += 1;
    } catch (error) {
      console.warn('Failed to compress existing image for item:', item.id, error);
      skippedCount += 1;
    }
  }

  renderMenu();
  showToast(`Compressed ${compressedCount} existing image(s). Skipped ${skippedCount}.`, 'success');
}
