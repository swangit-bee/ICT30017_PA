// ========== CLOCK FUNCTION ==========
function updateClock() {
    const now = new Date();
    const clockElement = document.getElementById('clock');
    if (clockElement) {
        clockElement.innerText = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
}
setInterval(updateClock, 1000);
updateClock();

// ========== MENU DATA ==========
let menuItems = [
    { name: "Latte", price: "$4.50", desc: "Smooth espresso with steamed milk", inStock: true },
    { name: "Americano", price: "$3.50", desc: "Espresso with hot water", inStock: true },
    { name: "Espresso", price: "$3.00", desc: "Strong and bold single shot", inStock: true },
    { name: "Matcha Latte", price: "$5.00", desc: "Ceremonial grade matcha", inStock: false },
    { name: "Caramel Macchiato", price: "$5.50", desc: "Vanilla, caramel, espresso", inStock: true },
    { name: "Croissant", price: "$3.00", desc: "Butter and flaky", inStock: true }
];

// ========== TOAST NOTIFICATION ==========
function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast-notification';
    toast.innerHTML = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// ========== RENDER MENU ==========
function renderMenu() {
    const container = document.getElementById('menuGrid');
    if (!container) return;
    container.innerHTML = '';
    
    menuItems.forEach((item, index) => {
        const card = document.createElement('div');
        card.className = `menu-card ${!item.inStock ? 'out-of-stock' : ''}`;
        card.innerHTML = `
            <div class="menu-header">
                <span class="menu-name">${item.name}</span>
                <span class="menu-price">${item.price}</span>
            </div>
            <div class="menu-desc">${item.desc}</div>
            <div class="menu-stock">
                <span>${item.inStock ? 'In Stock' : 'Out of Stock'}</span>
                <div class="stock-toggle ${item.inStock ? 'in-stock' : ''}" data-index="${index}">
                    <div class="knob"></div>
                </div>
            </div>
            <div class="quick-edit-container">
                <button class="quick-edit" data-index="${index}">Quick Edit</button>
            </div>
        `;
        container.appendChild(card);
    });
    
    document.querySelectorAll('.stock-toggle').forEach(toggle => {
        toggle.addEventListener('click', function() {
            const index = parseInt(this.dataset.index);
            menuItems[index].inStock = !menuItems[index].inStock;
            renderMenu();
            showToast(` ${menuItems[index].name} is now ${menuItems[index].inStock ? 'IN STOCK' : 'OUT OF STOCK'} - Synced to customer menu`);
        });
    });
    
    document.querySelectorAll('.quick-edit').forEach(btn => {
        btn.addEventListener('click', function() {
            const index = parseInt(this.dataset.index);
            const item = menuItems[index];
            
            const newPrice = prompt(`Edit price for ${item.name}:`, item.price);
            if (newPrice && newPrice !== item.price) {
                item.price = newPrice;
                renderMenu();
                showToast(` Price for ${item.name} updated to ${newPrice} - Synced to customer menu`);
            }
        });
    });
}

renderMenu();