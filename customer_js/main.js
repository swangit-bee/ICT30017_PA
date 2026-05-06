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

});
/* =========================================================
   IMAGE LIGHTBOX
========================================================= */

window.openImageLightbox = function(event) {

  event.stopPropagation();

  const modalImage =
    document.getElementById(
      'modal-image'
    );

  const lightbox =
    document.getElementById(
      'image-lightbox'
    );

  const lightboxImage =
    document.getElementById(
      'lightbox-image'
    );

  if (
    modalImage &&
    lightbox &&
    lightboxImage
  ) {

    lightboxImage.src =
      modalImage.src;

    lightboxImage.alt =
      modalImage.alt;

    lightbox.classList.add(
      'show'
    );

    document.body.style.overflow =
      'hidden';
  }
};


/* =========================================================
   CLOSE LIGHTBOX
========================================================= */

window.closeImageLightbox = function(event) {

  // CLOSE ONLY IF:
  // click background OR close button

  if (
    !event ||
    event.target.id ===
      'image-lightbox' ||
    event.target.closest(
      '.lightbox-close'
    )
  ) {

    const lightbox =
      document.getElementById(
        'image-lightbox'
      );

    if (lightbox) {

      lightbox.classList.remove(
        'show'
      );

      document.body.style.overflow =
        '';
    }
  }
};
/* =========================================================
   MENU SEARCH
========================================================= */

document.addEventListener("DOMContentLoaded", () => {

  const searchInput =
    document.getElementById("menu-search");

  if (!searchInput) return;

  searchInput.addEventListener("input", () => {

    const searchValue =
      searchInput.value
        .toLowerCase()
        .trim();

    const drinkCards =
      document.querySelectorAll(".drink-card");

    drinkCards.forEach(card => {

      const drinkName =
        card.querySelector(".drink-name")
          ?.innerText
          .toLowerCase();

      const drinkCategory =
        card.querySelector(".drink-category")
          ?.innerText
          .toLowerCase();

      const matches =
        drinkName.includes(searchValue)
        ||
        drinkCategory.includes(searchValue);

      card.style.display =
        matches
          ? "flex"
          : "none";
    });

    // OPTIONAL:
    // HIDE EMPTY SECTIONS

    const sections =
      document.querySelectorAll(
        ".menu-content-wrapper"
      );

    sections.forEach(section => {

      const visibleCards =
        section.querySelectorAll(
          '.drink-card[style="display: flex;"], .drink-card:not([style*="display: none"])'
        );

      const title =
        section.querySelector("h2");

      if (visibleCards.length === 0) {

        if (title) {
          title.style.display = "none";
        }

      } else {

        if (title) {
          title.style.display = "";
        }
      }
    });

  });

});