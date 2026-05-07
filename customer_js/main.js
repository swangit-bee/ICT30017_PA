// ================================
// LOAD COMPONENTS
// ================================

async function loadComponent(id, file) {

  const element =
    document.getElementById(id);

  if (!element) return;

  try {

    const response =
      await fetch(file);

    if (!response.ok) {
      throw new Error(
        `Failed to load ${file}`
      );
    }

    const html =
      await response.text();

    element.innerHTML = html;

    setActiveNav();

    updateCartBadge();

    updateStickyOffsets();

  } catch (error) {

    console.error(
      'Component loading error:',
      error
    );
  }
}

// ================================
// STICKY OFFSETS
// ================================

function updateStickyOffsets() {

  const navbar =
    document.querySelector('.navbar');

  if (!navbar) return;

  const navbarHeight =
    Math.ceil(
      navbar.getBoundingClientRect().height
    );

  document.documentElement.style.setProperty(
    '--menu-sticky-top',
    `${navbarHeight}px`
  );
}

// ================================
// ACTIVE NAVIGATION
// ================================

function setActiveNav() {

  const currentPage =
    window.location.pathname
      .split('/')
      .pop();

  const navLinks =
    document.querySelectorAll('.nav-link');

  navLinks.forEach(link => {

    if (
      link.dataset.page === currentPage
    ) {
      link.classList.add('active');
    }
  });
}

// ================================
// CART BADGE
// ================================

function updateCartBadge() {

  const cart =
    JSON.parse(
      localStorage.getItem('cart')
    ) || [];

  const totalItems =
    cart.reduce(
      (sum, item) =>
        sum + (item.quantity || 1),
      0
    );

  const badge =
    document.getElementById(
      'global-cart-count'
    );

  if (badge) {
    badge.textContent = totalItems;
  }
}

// ================================
// INITIALIZE
// ================================

document.addEventListener(
  'DOMContentLoaded',
  () => {

    loadComponent(
      'header-placeholder',
      'header.html'
    );

    loadComponent(
      'footer-placeholder',
      'footer.html'
    );

    updateStickyOffsets();

    window.addEventListener(
      'resize',
      updateStickyOffsets
    );
  }
);
