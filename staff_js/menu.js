// ========== GLOBAL VARIABLES ==========
let menuItems = [];
let realtimeRenderTimeout = null;
let activeCategory = 'All';
let searchQuery = '';
let searchDebounce = null;
let menuLoaded = false;


// ========== CLOCK FUNCTION ==========
function updateClock() {
    // Support either #clock-display (menu) or #clock (shared header)
    const clockElement = document.getElementById('clock-display') || document.getElementById('clock');
    const now = new Date();
    if (clockElement) {
        clockElement.innerText = now.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
    }
}
setInterval(updateClock, 1000);
updateClock();

// ========== TOAST NOTIFICATION ==========
function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast-notification';
    toast.textContent = message;
    document.body.appendChild(toast);
    toast.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: #333;
        color: white;
        padding: 12px 20px;
        border-radius: 6px;
        z-index: 10000;
        font-size: 14px;
        max-width: 300px;
        word-wrap: break-word;
    `;
    setTimeout(() => toast.remove(), 3000);
}

// ========== DATA NORMALIZATION ==========
function normalizeMenuItem(item) {
    if (!item) return {};
    const normalized = { ...item };

    if (item.image_url) normalized.imageUrl = item.image_url;
    if (item.price_hot) normalized.priceHot = item.price_hot;
    if (item.price_cold) normalized.priceCold = item.price_cold;
    if (item.price_blended) normalized.priceBlended = item.price_blended;

    delete normalized.image_url;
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

// ========== HELPERS ==========
function getMenuImageValue(item) {
    return item.imageUrl || item.image_url || item.image || '';
}

function normalizeCategory(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isItemAvailable(item) {
    return item.available === true || item.available === 'true' || item.available === 1 || item.available === '1';
}

function getCategoryOptions() {
    return ['All', 'Coffee', 'Non-Coffee', 'Smoothies', 'Tea', 'Add On'];
}

// ========== UPDATE MENU ITEM AVAILABILITY ==========
async function updateMenuItemAvailability(itemId, available) {
    try {
        const { error } = await supabase
            .from('menu')
            .update({ available, updated_at: new Date().toISOString() })
            .eq('id', itemId);

        if (error) throw error;

        console.info(`[Staff Menu] ✓ Updated item ${itemId} availability to ${available}`);
        return true;
    } catch (error) {
        console.error('[Staff Menu] Error updating availability:', error.message);
        showToast(`Error updating availability: ${error.message}`);
        return false;
    }
}

// ========== FILTER RENDER ==========
function renderFilters() {
    const categoryContainer = document.getElementById('category-filter');
    const searchEl = document.getElementById('menu-search');

    if (!categoryContainer || !searchEl) return;

    categoryContainer.innerHTML = getCategoryOptions().map(category => `
        <button class="filter-chip ${category === activeCategory ? 'active' : ''}" data-cat="${category}">${category}</button>
    `).join('');

    categoryContainer.querySelectorAll('.filter-chip').forEach(button => {
        button.addEventListener('click', () => {
            activeCategory = button.dataset.cat;
            renderFilters();
            renderMenu();
        });
    });

    searchEl.oninput = onSearchInput;
}

function onSearchInput(e) {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
        searchQuery = e.target.value || '';
        renderMenu();
    }, 200);
}

// ========== RENDER MENU ==========
function renderMenu() {
    const container = document.getElementById('menuGrid');
    if (!container) return;

    container.innerHTML = '';

    if (!menuLoaded) {
        container.innerHTML = `<div class="empty-state">Loading menu items...</div>`;
        return;
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = menuItems.filter(item => {
        const matchCategory = activeCategory === 'All' || normalizeCategory(item.category) === normalizeCategory(activeCategory);
        const matchSearch =
            !q ||
            item.name.toLowerCase().includes(q) ||
            (item.description || '').toLowerCase().includes(q) ||
            (item.category || '').toLowerCase().includes(q);

        return matchCategory && matchSearch;
    });

    // Update item count display
    const countEl = document.getElementById('item-count');
    if (countEl) {
        countEl.textContent = `${filtered.length} item${filtered.length !== 1 ? 's' : ''}`;
    }

    if (filtered.length === 0) {
        container.innerHTML = `<div class="empty-state">No menu items available.</div>`;
        return;
    }

    filtered.forEach(item => {
        const card = document.createElement('div');
        const available = isItemAvailable(item);
        card.className = `menu-card ${!available ? 'out-of-stock' : ''}`;

        const imageValue = getMenuImageValue(item);
        const imageHtml = imageValue && (String(imageValue).startsWith('http') || String(imageValue).startsWith('data:image'))
            ? `<img src="${imageValue}" alt="${item.name}" class="menu-img">`
            : `<div class="menu-fallback">☕</div>`;

        card.innerHTML = `
            <div class="menu-thumb">
                ${imageHtml}
            </div>
            <div class="menu-body">
                <div class="menu-header">
                    <span class="menu-name">${item.name}</span>
                </div>
                <div class="menu-category" style="font-size:12px;color:#666;margin:4px 0;">${item.category || ''}</div>
                ${item.description ? `<div class="menu-desc" style="font-size:13px;color:#555;margin:8px 0;">${item.description}</div>` : ''}
                <div class="menu-stock">
                    <span>${available ? 'Available' : 'Out of Stock'}</span>
                    <div class="stock-toggle ${available ? 'in-stock' : ''}" data-item-id="${item.id}">
                        <div class="knob"></div>
                    </div>
                </div>
            </div>
        `;

        container.appendChild(card);
    });

    container.querySelectorAll('.stock-toggle').forEach(toggle => {
        toggle.addEventListener('click', async function () {
            const itemId = this.dataset.itemId;
            const item = menuItems.find(menuItem => menuItem.id === itemId);
            if (!item) return;

            const newAvailability = !isItemAvailable(item);
            const success = await updateMenuItemAvailability(itemId, newAvailability);

            if (success) {
                item.available = newAvailability;
                renderMenu();
                showToast(`${item.name} is now ${newAvailability ? 'AVAILABLE' : 'OUT OF STOCK'}`);
            }
        });
    });
}

// ========== INITIALIZE MENU ==========
function initializeMenu() {
    console.info('[Staff Menu] Loading menu from Supabase...');
    loadData('menu', [], data => {
        menuLoaded = true;
        menuItems = normalizeMenuCollection(data);
        console.info(`[Staff Menu] ✓ Menu loaded: ${menuItems.length} items`);
        renderFilters();
        renderMenu();

        watchData('menu', data => {
            menuLoaded = true;
            menuItems = normalizeMenuCollection(data);
            console.info('[Staff Menu] 📡 Menu updated from Supabase (debounced)');

            clearTimeout(realtimeRenderTimeout);
            realtimeRenderTimeout = setTimeout(() => {
                renderFilters();
                renderMenu();
            }, 500);
        });
    });
}

// ========== DOM READY ==========
document.addEventListener('DOMContentLoaded', async () => {
    try {
      await window.supabaseAuthReady;
      const client=window.supabaseClient||window.supabase;
      const {data:{session},error}=await client.auth.getSession();
      if(error)throw error;
      if(!session?.user){window.location.href='Login.html';return;}
      const {data:employee,error:profileError}=await client.from('employees')
        .select('id,auth_id,name,role,status,dashboard_access')
        .eq('auth_id',session.user.id).maybeSingle();
      if(profileError)throw profileError;
      const role=String(employee?.role||'').toLowerCase();
      const status=String(employee?.status||'').toLowerCase();
      const allowed=role==='staff'&&['active','approved'].includes(status);
      if(!employee?.id||!allowed){await client.auth.signOut();window.location.href='Login.html';return;}
      window.currentUser={...session.user,role,employeeId:employee.id,name:employee.name,dashboardAccess:employee.dashboard_access===true};
      initializeMenu();
    } catch(error) { console.error('[Staff Menu]',error);showToast('Unable to authorize staff menu: '+error.message); }
});