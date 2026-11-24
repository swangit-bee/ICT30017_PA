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

    if (id === 'footer-placeholder') {
      loadPublicFooterSettings().catch(error => console.warn('[Footer] Unable to load public cafe details:', error));
    }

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
// PUBLIC CAFE DETAILS
// ================================
async function loadPublicFooterSettings() {
  const addressEl = document.getElementById('footer-cafe-address');
  if (!addressEl) return;
  if (typeof window.supabase === 'undefined' || typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_ANON_KEY === 'undefined') return;

  const client = window.supabaseClient || window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  window.supabaseClient = client;
  const { data, error } = await client.rpc('get_public_store_settings');
  if (error) throw error;

  const cafe = data?.cafe || {};
  const address = String(cafe.address || '').trim();
  const phone = String(cafe.phone || '').trim();
  const email = String(cafe.email || '').trim();

  if (address) addressEl.textContent = address;
  const phoneEl = document.getElementById('footer-cafe-phone');
  if (phoneEl && phone) phoneEl.textContent = phone;
  const emailEl = document.getElementById('footer-cafe-email');
  if (emailEl && email) emailEl.textContent = email;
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

  // Sanitize stored cart: ignore null/invalid entries
  const items = Array.isArray(cart)
    ? cart.filter(i => i && typeof i === 'object')
    : [];

  const totalItems =
    items.reduce((sum, item) => {
      const qty = Number(item && item.quantity) || 0;
      return sum + qty;
    }, 0);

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

function loadHomepageFeedback() {

  const feedbackScroll =
    document.getElementById(
      'feedbackScroll'
    );

  if (!feedbackScroll) return;

  // GET FEEDBACKS
  let feedbacks =
    JSON.parse(
      localStorage.getItem(
        'mcafe_feedbacks'
      )
    ) || [];

  // REMOVE DUPLICATES
  const uniqueFeedbacks =
    [];

  const seen =
    new Set();

  feedbacks.forEach(feedback => {

    const key =
      feedback.comment +
      feedback.user;

    if (!seen.has(key)) {

      seen.add(key);

      uniqueFeedbacks.push(feedback);

    }

  });

  // KEEP ONLY LATEST 5
  const latestFeedbacks =
    uniqueFeedbacks.slice(0, 5);

  // UPDATE STORAGE CLEANLY
  localStorage.setItem(
    'mcafe_feedbacks',
    JSON.stringify(latestFeedbacks)
  );

  // CLEAR OLD CONTENT
  feedbackScroll.innerHTML = '';

  // RENDER CARDS
  latestFeedbacks.forEach(
    feedback => {

      const card =
        document.createElement('div');

      card.className =
        'feedback-card';

      card.innerHTML = `

        <div class="feedback-stars">
          ${'⭐'.repeat(feedback.rating)}
        </div>

        <div class="feedback-comment">
          "${feedback.comment}"
        </div>

        <div class="feedback-user">
          — ${feedback.user}
        </div>

      `;

      feedbackScroll.appendChild(card);

    }
  );

}
document.addEventListener(
  'DOMContentLoaded',
  () => {

    loadHomepageFeedback();

    startFeedbackAutoScroll();

    initializeFeedbackNavigation();

  }
);

let feedbackAutoScroll;

function startFeedbackAutoScroll() {

  const container =
    document.getElementById(
      'feedbackScroll'
    );

  if (!container) return;

  let scrollPosition = 0;

  feedbackAutoScroll =
    setInterval(() => {

      const maxScroll =
        container.scrollWidth -
        container.clientWidth;

      if (
        scrollPosition >= maxScroll
      ) {

        scrollPosition = 0;

      } else {

        scrollPosition += 360;

      }

      container.scrollTo({

        left: scrollPosition,

        behavior: 'smooth'

      });

    }, 3500);

}
function initializeFeedbackNavigation() {

  const container =
    document.getElementById(
      'feedbackScroll'
    );

  const nextBtn =
    document.getElementById(
      'feedbackNext'
    );

  const prevBtn =
    document.getElementById(
      'feedbackPrev'
    );

  if (
    !container ||
    !nextBtn ||
    !prevBtn
  ) return;

  function pauseAutoScroll() {

    clearInterval(
      feedbackAutoScroll
    );

    setTimeout(() => {

      startFeedbackAutoScroll();

    }, 5000);

  }

  nextBtn.addEventListener(
    'click',
    () => {

      pauseAutoScroll();

      container.scrollBy({

        left: 360,

        behavior: 'smooth'

      });

    }
  );

  prevBtn.addEventListener(
    'click',
    () => {

      pauseAutoScroll();

      container.scrollBy({

        left: -360,

        behavior: 'smooth'

      });

    }
  );

}