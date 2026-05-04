document.addEventListener("DOMContentLoaded", () => {
  const getCurrentPage = () => {
    const currentPath = window.location.pathname;
    const currentPage = currentPath.split("/").pop();
    return currentPage || 'index.html';
  };

  const getActiveClass = (page) => getCurrentPage() === page ? ' active' : '';

  const fallbackHeader = `
    <nav class="navbar">
      <div class="container">
        <a href="index.html" class="nav-brand">
          <img src="assets/images/Mcafe_logo.png" alt="M Cafe" class="nav-logo">
        </a>

        <div class="nav-links">
          <a href="index.html" class="nav-link${getActiveClass('index.html')}" data-page="index.html">Home</a>
          <a href="menu.html" class="nav-link${getActiveClass('menu.html')}" data-page="menu.html">Menu</a>
          <a href="visit_us.html" class="nav-link${getActiveClass('visit_us.html')}" data-page="visit_us.html">Visit Us</a>
        </div>

        <div class="navbar-mobile-actions">
          <a href="cart.html" class="cart-icon">
            <i class="ph ph-shopping-cart cart-icon-md"></i>
            <span class="cart-badge" id="global-cart-count">0</span>
          </a>
        </div>
      </div>
    </nav>
  `;

  const fallbackFooter = `
    <footer class="site-footer">
      <div class="container">
        <div class="footer-grid">
          <div class="footer-brand">
            <h4><i class="ph ph-coffee"></i> M Café</h4>
            <p class="footer-brand-desc">Your daily coffee companion at Swinburne University. Fresh brews, quick service, great vibes.</p>
          </div>

          <div class="footer-links">
            <h4>Quick Links</h4>
            <ul>
              <li><a href="index.html">Home</a></li>
              <li><a href="menu.html">Menu</a></li>
              <li><a href="visit_us.html">Visit Us</a></li>
              <li><a href="tracking.html">Track Order</a></li>
            </ul>
          </div>

          <div class="footer-contact">
            <h4>Contact Us</h4>
            <p><i class="ph ph-map-pin"></i> Borneo Atrium, Swinburne University</p>
            <p><i class="ph ph-phone"></i> +60 12-345 6789</p>
            <p><i class="ph ph-envelope"></i> mcafe@swinburne.edu.my</p>
          </div>

          <div class="footer-qr">
            <h4>Quick Order</h4>
            <div class="qr-placeholder" style="width: 80px; height: 80px; display: flex; align-items: center; justify-content: center; background: var(--accent-color); border-radius: var(--border-radius);">
              <i class="ph ph-qr-code" style="font-size: 2rem; color: var(--dark-green);"></i>
            </div>
            <p style="font-size: 0.85rem; margin-top: 0.5rem; color: #777;">Scan to order now</p>
          </div>
        </div>

        <div class="footer-bottom" style="text-align: center; padding-top: 1.5rem; border-top: 1px solid var(--accent-color); font-size: 0.875rem; color: #777; margin-top: 1.5rem;">
          &copy; 2026 M Café. All rights reserved.
        </div>
      </div>
    </footer>
  `;

  const updateGlobalCartCount = () => {
    const countSpan = document.getElementById('global-cart-count');
    if (countSpan) {
      const storedCount = localStorage.getItem('cartCount') || 0;
      countSpan.innerText = storedCount;
    }
  };

  updateGlobalCartCount();
  const canLoadComponents = window.location.protocol !== 'file:';

  // Load Header
  const headerPlaceholder = document.getElementById("header-placeholder");
  if (headerPlaceholder) {
    if (!headerPlaceholder.innerHTML.trim()) {
      headerPlaceholder.innerHTML = fallbackHeader;
      updateGlobalCartCount();
    }

    if (canLoadComponents) {
      fetch("header.html")
        .then(response => response.text())
        .then(data => {
          headerPlaceholder.innerHTML = data;
          
          // Highlight active link based on current page
          const currentPage = getCurrentPage();
          
          const links = document.querySelectorAll(".nav-link");
          links.forEach(link => {
            if (link.getAttribute("data-page") === currentPage) {
              link.classList.add("active");
            }
          });
          
          // Initialize global cart count if we have it in localStorage
          updateGlobalCartCount();
        })
        .catch(err => {
          headerPlaceholder.innerHTML = fallbackHeader;
          updateGlobalCartCount();
          console.warn("Using fallback header markup:", err);
        });
    }
  }

  // Load Footer
  const footerPlaceholder = document.getElementById("footer-placeholder");
  if (footerPlaceholder) {
    if (!footerPlaceholder.innerHTML.trim()) {
      footerPlaceholder.innerHTML = fallbackFooter;
    }

    if (canLoadComponents) {
      fetch("footer.html")
        .then(response => response.text())
        .then(data => {
          footerPlaceholder.innerHTML = data;
        })
        .catch(err => {
          footerPlaceholder.innerHTML = fallbackFooter;
          console.warn("Using fallback footer markup:", err);
        });
    }
  }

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
      
      // Filter headers
      document.querySelectorAll('.menu-content-wrapper h2').forEach(h2 => {
        if (categoryId === 'all' || h2.id === categoryId) {
          h2.style.display = '';
        } else {
          h2.style.display = 'none';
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
});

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
  let count = parseInt(localStorage.getItem('cartCount') || 0);
  count++;
  localStorage.setItem('cartCount', count);

  const countSpan = document.getElementById('global-cart-count');
  if (countSpan) countSpan.innerText = count;

  const toast = document.getElementById('cart-toast');
  if (toast) {
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2000);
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
  
  // Default fallback: lowercase and replace spaces with hyphens
  return drinkName.toLowerCase().replace(/\s+/g, '-') + '.png';
}

// OPEN MODAL
window.openDrinkModal = function(event) {
  const card = event.target.closest('.drink-card');
  if (!card) return;

  const btn = card.querySelector('.btn-icon');
  const name = card.querySelector('.drink-name').innerText;

  modalHotPrice = parseFloat(btn.dataset.hot) || 0;
  modalColdPrice = parseFloat(btn.dataset.cold) || 0;

  selectedTemp = "hot";
  modalMilkPrice = 0;
  modalAddonPrice = 0;
  modalQty = 1;

  document.getElementById('modal-drink-name').innerText = name;
  document.getElementById('modal-qty').innerText = modalQty;

  // 🔥 SET IMAGE INTO MODAL
  const imageContainer = card.querySelector('.drink-image-container');
  const modalImageContainer = document.querySelector('.modal-image-container');
  const modalImg = document.getElementById('modal-image');

  // Prefer an <img> inside the card; otherwise build a fallback filename
  const cardImg = imageContainer ? imageContainer.querySelector('img') : null;
  let imageUrl = '';

  if (cardImg && cardImg.src) {
    imageUrl = cardImg.src;
  } else {
    const imageName = getImageFileName(name);
    imageUrl = `assets/images/${imageName}`;
  }

  if (modalImg) {
    modalImg.src = imageUrl;
    modalImg.alt = name;
  } else if (modalImageContainer) {
    // fallback if modal markup doesn't include an <img>
    modalImageContainer.style.backgroundImage = `url(${imageUrl})`;
    modalImageContainer.style.backgroundSize = 'cover';
    modalImageContainer.style.backgroundPosition = 'center';
  }

  // Hide temperature selector for iced categories (New Drinks, Ice Blended, Smoothies)
  const tempSection = document.getElementById('modal-temp-section');
  const cardCategory = (card.querySelector('.drink-category') && card.querySelector('.drink-category').innerText || '').trim().toLowerCase();
  if (tempSection) {
    const hideTempFor = ['new drinks', 'ice blended', 'smoothies'];
    const shouldHideTemp = hideTempFor.includes(cardCategory) || cardCategory.includes('new');

    if (shouldHideTemp) {
      tempSection.style.display = 'none';
      // force cold pricing for iced drinks
      selectedTemp = 'cold';
      // update temp button states to cold if present
      tempSection.querySelectorAll('.option-btn').forEach(b => b.classList.remove('active'));
      const coldBtn = Array.from(tempSection.querySelectorAll('.option-btn')).find(b => b.innerText.trim().toLowerCase() === 'cold');
      if (coldBtn) coldBtn.classList.add('active');
    } else {
      tempSection.style.display = '';
      // ensure hot is default active
      tempSection.querySelectorAll('.option-btn').forEach(b => b.classList.remove('active'));
      const hotBtn = Array.from(tempSection.querySelectorAll('.option-btn')).find(b => b.innerText.trim().toLowerCase() === 'hot');
      if (hotBtn) hotBtn.classList.add('active');
      // restore default selection
      selectedTemp = 'hot';
    }
  }

  updateModalPrice();
  document.getElementById('drink-modal').classList.add('show');
};


// TEMPERATURE
window.selectTemp = function(btn, type) {
  selectedTemp = type;

  btn.parentElement.querySelectorAll('.option-btn')
    .forEach(b => b.classList.remove('active'));

  btn.classList.add('active');

  updateModalPrice();
};


// MILK
window.selectOption = function(btn, group, extraPrice) {
  btn.parentElement.querySelectorAll('.option-btn')
    .forEach(b => b.classList.remove('active'));

  btn.classList.add('active');

  if (group === 'milk') {
    modalMilkPrice = extraPrice || 0;
    updateModalPrice();
  }
};


// ADDONS
window.toggleAddon = function(btn, price) {
  btn.classList.toggle('active');

  modalAddonPrice += btn.classList.contains('active') ? price : -price;

  updateModalPrice();
};


// QUANTITY
window.changeModalQty = function(change) {
  modalQty = Math.max(1, modalQty + change);

  document.getElementById('modal-qty').innerText = modalQty;
  updateModalPrice();
};


// PRICE
function updateModalPrice() {
  const base = selectedTemp === "hot" ? modalHotPrice : modalColdPrice;
  const total = (base + modalMilkPrice + modalAddonPrice) * modalQty;

  document.getElementById('modal-total-price').innerText =
    "RM " + total.toFixed(2);
}


// CLOSE MODAL
window.closeDrinkModal = function() {
  document.getElementById('drink-modal').classList.remove('show');
};


// ================= LIGHTBOX =================

// OPEN FULL IMAGE
window.openImageLightbox = function(event) {
  event.stopPropagation();
  const container = event.currentTarget;
  if (!container) return;

  // Prefer an <img> inside the modal container
  const modalImg = container.querySelector && container.querySelector('img');
  let imageUrl = '';

  if (modalImg && modalImg.src) {
    imageUrl = modalImg.src;
  } else {
    const bg = window.getComputedStyle(container).backgroundImage;
    if (!bg || bg === 'none') return;
    imageUrl = bg.replace(/^url\(["']?/, '').replace(/["']?\)$/, '');
  }

  document.getElementById('lightbox-image').src = imageUrl;
  document.getElementById('image-lightbox').classList.add('show');
};


// CLOSE LIGHTBOX
window.closeImageLightbox = function(event) {
  if (event && event.target.id !== 'image-lightbox') return;

  document.getElementById('image-lightbox').classList.remove('show');
};


// ADD TO CART (UNCHANGED)
window.confirmAddToCart = function() {
  closeDrinkModal();
  addToCart();
};