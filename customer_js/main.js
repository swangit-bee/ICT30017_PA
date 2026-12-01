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

    updateHeaderCartLink();

    setActiveNav();

    updateCartBadge();

    updateStickyOffsets();
    initializeMobileMenu();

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

  const menuHeader =
    document.querySelector('.menu-header');

  const searchSection =
    document.querySelector('.search-section');

  if (!navbar) return;

  const navbarHeight =
    Math.ceil(
      navbar.getBoundingClientRect().height
    );

  const headerHeight =
    menuHeader
      ? Math.ceil(menuHeader.getBoundingClientRect().height)
      : 0;

  const searchHeight =
    searchSection
      ? Math.ceil(searchSection.getBoundingClientRect().height)
      : 0;

  const totalTop =
    navbarHeight + headerHeight + searchHeight;

  document.documentElement.style.setProperty(
    '--menu-sticky-top',
    `${totalTop}px`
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

  const requestedMode =
    new URLSearchParams(window.location.search).get('mode') === 'bulk'
      ? 'bulk'
      : 'normal';

  navLinks.forEach(link => {
    const linkMode = link.dataset.orderMode === 'bulk' ? 'bulk' : 'normal';
    const isActive =
      link.dataset.page === currentPage &&
      linkMode === requestedMode;

    link.classList.toggle('active', isActive);
  });
}


// ================================
// MODE-AWARE HEADER CART LINK
// ================================

function updateHeaderCartLink() {

  const cartLink = document.querySelector('.cart-icon');
  if (!cartLink) return;

  const currentPage =
    window.location.pathname.split('/').pop();

  const requestedMode =
    new URLSearchParams(window.location.search).get('mode');

  const isBulkMode =
    window.MCoffeeOrderMode === 'bulk' ||
    requestedMode === 'bulk' ||
    currentPage === 'schedule-bulk-order.html';

  cartLink.href = isBulkMode
    ? 'schedule-bulk-order.html#bulk-order-summary'
    : 'cart.html';

  cartLink.setAttribute(
    'aria-label',
    isBulkMode ? 'Bulk Order Cart' : 'Shopping Cart'
  );
}

// ================================
// CART BADGE
// ================================

function updateCartBadge() {

  const cart =
    JSON.parse(
      localStorage.getItem('cart')
    ) || [];

  // Sanitize stored cart: ignore null/invalid entries
  const items = Array.isArray(cart)
    ? cart.filter(i => i && typeof i === 'object')
    : [];

  const regularCartTotal =
    items.reduce((sum, item) => {
      const qty = Number(item && item.quantity) || 0;
      return sum + qty;
    }, 0);

  const totalItems =
    window.MCoffeeOrderMode === 'bulk' &&
    Number.isFinite(window.MCoffeeActiveCartCount)
      ? window.MCoffeeActiveCartCount
      : regularCartTotal;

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
/* ================================
   MOBILE MENU
================================ */

function initializeMobileMenu() {

  const oldBtn =
    document.getElementById(
      'mobile-menu-btn'
    );

  const mobileNav =
    document.getElementById(
      'mobile-nav'
    );

  if (
    !oldBtn ||
    !mobileNav
  ) return;

  /* REMOVE OLD EVENT LISTENERS */

  const mobileMenuBtn =
    oldBtn.cloneNode(true);

  oldBtn.parentNode.replaceChild(
    mobileMenuBtn,
    oldBtn
  );

  /* ADD CLEAN EVENT */

  mobileMenuBtn.addEventListener(
    'click',
    () => {

      mobileNav.classList.toggle(
        'active'
      );

      const icon =
        mobileMenuBtn.querySelector('i');

      if (
        mobileNav.classList.contains(
          'active'
        )
      ) {

        icon.className =
          'ph ph-x';

      } else {

        icon.className =
          'ph ph-list';
      }
    }
  );
}
// ================================
// HERO ANIMATION
// ================================

document.addEventListener(
'DOMContentLoaded',
() => {

const animatedItems =
  document.querySelectorAll(
    '.animate-item'
  );

animatedItems.forEach(item => {

  const delay =
    parseFloat(
      item.dataset.delay
    ) * 1000;

  setTimeout(() => {

    item.classList.add(
      'is-visible'
    );

  }, delay);
});

}
);
// ================================
// HERO SCROLL BUTTON
// ================================

document.addEventListener(
  'DOMContentLoaded',
  () => {

    const scrollBtn =
      document.getElementById(
        'scroll-visit-btn'
      );

    const visitSection =
      document.getElementById(
        'visit-content'
      );

    if (
      scrollBtn &&
      visitSection
    ) {

      scrollBtn.addEventListener(
        'click',
        () => {

          visitSection.scrollIntoView({

            behavior: 'smooth',
            block: 'start'
          });
        }
      );
    }
  }
);

let homepageFeedbackClient = null;
let feedbackAutoScroll = null;
let feedbackRestartTimeout = null;

function getHomepageSupabaseClient() {
  if (homepageFeedbackClient) return homepageFeedbackClient;
  if (
    !window.supabase ||
    typeof SUPABASE_URL === 'undefined' ||
    typeof SUPABASE_ANON_KEY === 'undefined'
  ) return null;

  homepageFeedbackClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return homepageFeedbackClient;
}

async function loadHomepageFeedback() {
  const container = document.getElementById('feedbackScroll');
  if (!container) return;

  container.replaceChildren();
  const client = getHomepageSupabaseClient();

  if (!client) {
    const message = document.createElement('p');
    message.className = 'feedback-empty';
    message.textContent = 'Feedback is temporarily unavailable.';
    container.appendChild(message);
    return;
  }

  try {
    const { data, error } = await client.rpc('get_homepage_feedback');
    if (error) throw error;

    const feedbacks = Array.isArray(data) ? data : [];
    if (!feedbacks.length) {
      const message = document.createElement('p');
      message.className = 'feedback-empty';
      message.textContent = 'Be the first to share your M Coffee experience.';
      container.appendChild(message);
      return;
    }

    feedbacks.slice(0, 5).forEach(feedback => {
      const card = document.createElement('article');
      card.className = 'feedback-card';

      const stars = document.createElement('div');
      stars.className = 'feedback-stars';
      stars.setAttribute('aria-label', `${feedback.rating} out of 5 stars`);
      stars.textContent = '★'.repeat(Math.max(0, Math.min(5, Number(feedback.rating) || 0)));

      const items = document.createElement('div');
      items.className = 'feedback-items';
      const itemSummary = Array.isArray(feedback.ordered_items)
        ? feedback.ordered_items
            .map(item => {
              const name = String(item?.name || '').trim();
              const quantity = Math.max(1, Number(item?.quantity) || 1);
              return name ? `${name} ×${quantity}` : '';
            })
            .filter(Boolean)
            .join(', ')
        : '';
      items.textContent = itemSummary ? `Ordered: ${itemSummary}` : 'Ordered items unavailable';

      const comment = document.createElement('div');
      comment.className = 'feedback-comment';
      comment.textContent = `“${String(feedback.comment || '')}”`;

      const customer = document.createElement('div');
      customer.className = 'feedback-user';
      customer.textContent = `— ${String(feedback.customer_name || 'M Coffee Customer')}`;

      card.append(stars, items, comment, customer);
      container.appendChild(card);
    });

    updateFeedbackCarouselAvailability();
  } catch (error) {
    console.error('Unable to load homepage feedback:', error);
    const message = document.createElement('p');
    message.className = 'feedback-empty';
    message.textContent = 'Feedback is temporarily unavailable.';
    container.appendChild(message);
  }
}

function getFeedbackScrollStep() {
  const container = document.getElementById('feedbackScroll');
  const firstCard = container?.querySelector('.feedback-card');
  if (!container || !firstCard) return 360;

  const styles = window.getComputedStyle(container);
  const gap = parseFloat(styles.columnGap || styles.gap) || 0;
  return firstCard.getBoundingClientRect().width + gap;
}

function updateFeedbackCarouselAvailability() {
  const container = document.getElementById('feedbackScroll');
  const hasOverflow = !!container &&
    container.scrollWidth > container.clientWidth + 4;

  ['feedbackPrev', 'feedbackNext'].forEach(id => {
    const button = document.getElementById(id);
    if (button) button.style.visibility = hasOverflow ? 'visible' : 'hidden';
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  await loadHomepageFeedback();
  updateFeedbackCarouselAvailability();
  startFeedbackAutoScroll();
  initializeFeedbackNavigation();
  window.addEventListener('resize', updateFeedbackCarouselAvailability);
});

function startFeedbackAutoScroll() {
  clearInterval(feedbackAutoScroll);

  const container = document.getElementById('feedbackScroll');
  if (!container) return;

  feedbackAutoScroll = setInterval(() => {
    const maxScroll = container.scrollWidth - container.clientWidth;
    if (maxScroll <= 4) return;

    const step = getFeedbackScrollStep();
    const atEnd = container.scrollLeft >= maxScroll - 8;

    container.scrollTo({
      left: atEnd ? 0 : Math.min(container.scrollLeft + step, maxScroll),
      behavior: 'smooth'
    });
  }, 3500);
}

function initializeFeedbackNavigation() {
  const container = document.getElementById('feedbackScroll');
  const nextBtn = document.getElementById('feedbackNext');
  const prevBtn = document.getElementById('feedbackPrev');

  if (!container || !nextBtn || !prevBtn) return;

  function pauseAutoScroll() {
    clearInterval(feedbackAutoScroll);
    clearTimeout(feedbackRestartTimeout);
    feedbackRestartTimeout = setTimeout(startFeedbackAutoScroll, 5000);
  }

  nextBtn.addEventListener('click', () => {
    pauseAutoScroll();
    container.scrollBy({ left: getFeedbackScrollStep(), behavior: 'smooth' });
  });

  prevBtn.addEventListener('click', () => {
    pauseAutoScroll();
    container.scrollBy({ left: -getFeedbackScrollStep(), behavior: 'smooth' });
  });
}
