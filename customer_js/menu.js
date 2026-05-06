/* =========================================================
     MENU PAGE LOGIC: Tabs, Search, and Clickable Images
     ========================================================= */
  
  // 1. Make drink images clickable to open modal
  document.querySelectorAll('.drink-image-container').forEach(container => {
    container.style.cursor = 'pointer';
    container.addEventListener('click', (e) => {
      if (typeof window.openDrinkModal === 'function') {
        window.openDrinkModal(e);
      }
    });
  });

  // 2. Tab Navigation Logic
  const categoryBtns = document.querySelectorAll('.category-btn');
  categoryBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault(); // Stop page scrolling
      
      // Update active state on buttons
      categoryBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      const categoryId = btn.getAttribute('href').substring(1); // 'all', 'coffee', etc
      const categoryName = btn.innerText.toLowerCase(); // 'all', 'coffee', 'new drinks'
      
      // Clear search input if switching tabs
      const searchInput = document.getElementById('menu-search');
      if (searchInput) searchInput.value = '';

      // Filter drink cards
      document.querySelectorAll('.drink-card').forEach(card => {
        if (categoryId === 'all') {
          card.style.display = ''; 
        } else {
          const cardCat = card.querySelector('.drink-category').innerText.toLowerCase();
          if (cardCat === categoryName) {
            card.style.display = '';
          } else {
            card.style.display = 'none';
          }
        }
      });
      
// ====================================
// FIX CATEGORY SECTION SPACING
// ====================================

document
  .querySelectorAll('.menu-content-wrapper h2')
  .forEach(h2 => {

    const nextGrid = h2.nextElementSibling;

    if (
      categoryId === 'all'
      ||
      h2.id === categoryId
    ) {

      h2.style.display = '';

      if (nextGrid) {
        nextGrid.style.display = 'grid';
      }

    } else {

      h2.style.display = 'none';

      if (nextGrid) {
        nextGrid.style.display = 'none';
      }
    }
    });
    });
  });

  // 3. Search Bar Logic
  const searchInput = document.getElementById('menu-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      const term = e.target.value.toLowerCase();
      
      // Remove active state from tabs since we are searching globally
      if (term !== '') {
        categoryBtns.forEach(b => b.classList.remove('active'));
      }
      
      document.querySelectorAll('.drink-card').forEach(card => {
        const name = card.querySelector('.drink-name').innerText.toLowerCase();
        if (name.includes(term)) {
          card.style.display = '';
        } else {
          card.style.display = 'none';
        }
      });
      
      // Hide section headers when searching
      document.querySelectorAll('.menu-content-wrapper h2').forEach(h2 => {
        if (term === '') {
          // If search is cleared, simulate click on "All" tab to reset layout
          const allBtn = document.querySelector('a[href="#all"]');
          if (allBtn) allBtn.click();
        } else {
          h2.style.display = 'none';
        }
      });
    });
  }

// Helper for cart page since we extracted it
window.addToCart = function() {
  let count = parseInt(localStorage.getItem('cartCount') || 0);
  count++;
  localStorage.setItem('cartCount', count);
  
  const countSpan = document.getElementById('global-cart-count');
  if (countSpan) {
    countSpan.innerText = count;
  }
  
  const toast = document.getElementById('cart-toast');
  if (toast) {
    toast.classList.add('show');
    setTimeout(() => {
      toast.classList.remove('show');
    }, 2000);
  } else {
    alert("Item added to cart!");
  }
}

document.addEventListener("DOMContentLoaded", () => {

  const updateGlobalCartCount = () => {
    const countSpan = document.getElementById('global-cart-count');
    if (countSpan) {
      const storedCount = localStorage.getItem('cartCount') || 0;
      countSpan.innerText = storedCount;
    }
  };

  updateGlobalCartCount();

  /* CLICK IMAGE TO OPEN MODAL */
document.querySelectorAll('.drink-image-container').forEach(container => {

  container.style.cursor = 'pointer';

  container.addEventListener('click', (e) => {
    window.openDrinkModal(e);
  });

});

});


// ================= CART =================

window.addToCart = function() {

  let count =
    parseInt(localStorage.getItem('cartCount') || 0);

  count++;

  localStorage.setItem('cartCount', count);

  const countSpan =
    document.getElementById('global-cart-count');

  if (countSpan) {
    countSpan.innerText = count;
  }

  const toast =
    document.getElementById('cart-toast');

  if (toast) {

    toast.classList.add('show');

    setTimeout(() => {
      toast.classList.remove('show');
    }, 2000);
  }
};


// ================= MODAL =================

let modalHotPrice = 0;
let modalColdPrice = 0;

let selectedTemp = "hot";

let modalMilkPrice = 0;
let modalAddonPrice = 0;

let modalQty = 1;


// ================= IMAGE FILE MAPPING =================

function getImageFileName(drinkName) {

  const imageMap = {

    'Matcha Latte': 'ice-matcha-latte.png',

    'Latte': 'ice-latte.png'
  };

  if (imageMap[drinkName]) {
    return imageMap[drinkName];
  }

  return drinkName
    .toLowerCase()
    .replace(/\s+/g, '-') + '.png';
}


// ================= OPEN MODAL =================

window.openDrinkModal = function(event) {

  const card =
    event.target.closest('.drink-card');

  if (!card) return;

  const btn =
    card.querySelector('.btn-icon');

  const name =
    card.querySelector('.drink-name').innerText;

  // ===============================
  // PRICE
  // ===============================

  modalHotPrice =
    parseFloat(btn.dataset.hot);

  modalColdPrice =
    parseFloat(btn.dataset.cold);

  // Handle drinks with only one temp

  if (
    isNaN(modalHotPrice)
    &&
    !isNaN(modalColdPrice)
  ) {

    modalHotPrice = modalColdPrice;
  }

  if (
    isNaN(modalColdPrice)
    &&
    !isNaN(modalHotPrice)
  ) {

    modalColdPrice = modalHotPrice;
  }

  // ===============================
  // RESET VALUES
  // ===============================

  selectedTemp = "hot";

  modalMilkPrice = 0;
  modalAddonPrice = 0;

  modalQty = 1;

  // ===============================
  // MODAL TEXT
  // ===============================

  document.getElementById(
    'modal-drink-name'
  ).innerText = name;

  document.getElementById(
    'modal-qty'
  ).innerText = modalQty;

  // ===============================
  // IMAGE
  // ===============================

  const imageContainer =
    card.querySelector('.drink-image-container');

  const modalImg =
    document.getElementById('modal-image');

  const cardImg =
    imageContainer.querySelector('img');

  if (cardImg && modalImg) {

    modalImg.src = cardImg.src;

    modalImg.alt = name;
  }

  // ===============================
  // TEMPERATURE LOGIC
  // ===============================

  const tempSection =
    document.getElementById(
      'modal-temp-section'
    );

  const cardCategory =
    card.querySelector('.drink-category')
      ?.innerText
      .trim()
      .toLowerCase();

  // ONLY THESE CATEGORIES
  // HAVE HOT / ICED

  const tempCategories = [
    'coffee',
    'non-coffee',
    'tea'
  ];

  const showTemperature =
    tempCategories.includes(cardCategory);

  if (showTemperature) {

    tempSection.style.display = '';

    selectedTemp = 'hot';

    tempSection
      .querySelectorAll('.option-btn')
      .forEach(btn => {
        btn.classList.remove('active');
      });

    const hotBtn = Array.from(
      tempSection.querySelectorAll('.option-btn')
    ).find(btn =>
      btn.innerText
        .trim()
        .toLowerCase() === 'hot'
    );

    if (hotBtn) {
      hotBtn.classList.add('active');
    }

  } else {

    // NEW DRINKS
    // ICE BLENDED
    // SMOOTHIES

    tempSection.style.display = 'none';

    selectedTemp = 'cold';
  }

  // ===============================
  // RESET MILK OPTIONS
  // ===============================

  document.querySelectorAll(
    '.option-section .option-btn'
  ).forEach(btn => {

    if (
      btn.innerText.includes('Fresh Milk')
    ) {

      btn.classList.add('active');

    } else if (
      !btn.classList.contains('toggle-btn')
    ) {

      btn.classList.remove('active');
    }
  });

  // RESET ADDONS

  document.querySelectorAll(
    '.toggle-btn'
  ).forEach(btn => {
    btn.classList.remove('active');
  });

  // ===============================
  // UPDATE PRICE
  // ===============================

  updateModalPrice();

  // ===============================
  // OPEN MODAL
  // ===============================

  document.getElementById(
    'drink-modal'
  ).classList.add('show');
};


// ================= TEMPERATURE =================

window.selectTemp = function(btn, type) {

  selectedTemp = type;

  btn.parentElement
    .querySelectorAll('.option-btn')
    .forEach(b => {
      b.classList.remove('active');
    });

  btn.classList.add('active');

  updateModalPrice();
};


// ================= MILK =================

window.selectOption = function(
  btn,
  group,
  extraPrice
) {

  btn.parentElement
    .querySelectorAll('.option-btn')
    .forEach(b => {
      b.classList.remove('active');
    });

  btn.classList.add('active');

  if (group === 'milk') {

    modalMilkPrice =
      extraPrice || 0;

    updateModalPrice();
  }
};


// ================= ADDONS =================

window.toggleAddon = function(btn, price) {

  btn.classList.toggle('active');

  modalAddonPrice +=
    btn.classList.contains('active')
      ? price
      : -price;

  updateModalPrice();
};


// ================= QUANTITY =================

window.changeModalQty = function(change) {

  modalQty =
    Math.max(1, modalQty + change);

  document.getElementById(
    'modal-qty'
  ).innerText = modalQty;

  updateModalPrice();
};


// ================= PRICE =================

function updateModalPrice() {

  const base =
    selectedTemp === "hot"
      ? modalHotPrice
      : modalColdPrice;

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
    "RM " + total.toFixed(2);
}


// ================= CLOSE MODAL =================

window.closeDrinkModal = function() {

  document.getElementById(
    'drink-modal'
  ).classList.remove('show');
};


// ================= LIGHTBOX =================

// OPEN IMAGE

window.openImageLightbox = function(event) {

  event.stopPropagation();

  const container =
    event.currentTarget;

  if (!container) return;

  const modalImg =
    container.querySelector('img');

  let imageUrl = '';

  if (modalImg && modalImg.src) {

    imageUrl = modalImg.src;

  } else {

    const bg =
      window.getComputedStyle(container)
        .backgroundImage;

    if (!bg || bg === 'none') return;

    imageUrl =
      bg.replace(/^url\(["']?/, '')
        .replace(/["']?\)$/, '');
  }

  document.getElementById(
    'lightbox-image'
  ).src = imageUrl;

  document.getElementById(
    'image-lightbox'
  ).classList.add('show');
};


// CLOSE IMAGE

window.closeImageLightbox = function(event) {

  if (
    event
    &&
    event.target.id !== 'image-lightbox'
  ) return;

  document.getElementById(
    'image-lightbox'
  ).classList.remove('show');
};


// ================= ADD TO CART =================

window.confirmAddToCart = function() {

  closeDrinkModal();

  addToCart();
};
