/* =========================================================
   CART SYSTEM
========================================================= */

let cart =
  JSON.parse(localStorage.getItem('cart'))
  || [];


/* =========================================================
   DOM
========================================================= */

const cartItemsContainer =
  document.getElementById('cart-items');

const subtotalPrice =
  document.getElementById('subtotal-price');

const sstPrice =
  document.getElementById('sst-price');

const totalPrice =
  document.getElementById('total-price');


/* =========================================================
   SAVE CART
========================================================= */

function saveCart() {

  localStorage.setItem(
    'cart',
    JSON.stringify(cart)
  );

  updateCartBadge();
}


/* =========================================================
   UPDATE BADGE
========================================================= */

function updateCartBadge() {

  const badge =
    document.getElementById(
      'global-cart-count'
    );

  if (!badge) return;

  const totalItems =
    cart.reduce(
      (sum, item) =>
        sum + item.quantity,
      0
    );

  badge.innerText = totalItems;
}


/* =========================================================
   RENDER CART
========================================================= */

function renderCart() {

  if (!cartItemsContainer) return;

  /* EMPTY */

  if (cart.length === 0) {

    cartItemsContainer.innerHTML = `

      <div class="empty-cart">

        <i class="ph ph-shopping-cart"></i>

        <h3>Your cart is empty</h3>

        <p>
          Add your favorite drinks to start ordering.
        </p>

        <a
          href="menu.html"
          class="btn btn-primary"
        >
          Browse Menu
        </a>

      </div>
    `;

    updateSummary();

    return;
  }

  /* ITEMS */

  cartItemsContainer.innerHTML =
    cart.map((item, index) => {

      const itemTotal =
        item.price * item.quantity;

      return `

        <div class="cart-item">

          <!-- IMAGE -->
          <img
            src="${item.image}"
            alt="${item.name}"
            class="cart-item-image"
          >

          <!-- INFO -->
          <div class="cart-item-info">

            <h3 class="cart-item-name">
              ${item.name}
            </h3>

            <p class="cart-item-price">
              RM ${item.price.toFixed(2)}
            </p>

            <!-- TAGS -->
            <div class="cart-tags">

              ${
                item.temperature
                ? `
                  <span class="cart-tag">
                    ${item.temperature}
                  </span>
                `
                : ''
              }

              ${
                item.milk
                ? `
                  <span class="cart-tag">
                    ${item.milk}
                  </span>
                `
                : ''
              }

              ${
                item.addons?.map(addon => `

                  <span class="cart-tag addon-tag">

                    ${addon}

                    <button
                      class="addon-remove-btn"
                      onclick="removeAddon(${index}, '${addon}')"
                    >

                      <i class="ph ph-x"></i>

                    </button>

                  </span>

                `).join('')
              }

            </div>

            <!-- NOTES -->
            ${
              item.notes
              ? `
                <p class="cart-notes">
                  "${item.notes}"
                </p>
              `
              : ''
            }

          </div>

          <!-- ACTIONS -->
          <div class="cart-item-actions">

            <!-- QUANTITY -->
            <div class="modal-qty-control">

              <button
                class="modal-qty-btn"
                onclick="changeCartQty(${index}, -1)"
              >

                <i class="ph ph-minus"></i>

              </button>

              <span class="modal-qty-val">
                ${item.quantity}
              </span>

              <button
                class="modal-qty-btn"
                onclick="changeCartQty(${index}, 1)"
              >

                <i class="ph ph-plus"></i>

              </button>

            </div>

            <!-- TOTAL -->
            <div class="item-total">

              RM ${itemTotal.toFixed(2)}

            </div>

            <!-- EDIT -->
            <button
              class="edit-btn"
              onclick="editCartItem(${index})"
            >

              <i class="ph ph-pencil-simple"></i>

              Edit

            </button>

            <!-- REMOVE -->
            <button
              class="remove-btn"
              onclick="removeCartItem(${index})"
            >

              <i class="ph ph-trash"></i>

              Remove

            </button>

          </div>

        </div>
      `;
    }).join('');

  updateSummary();
}
/* =========================================================
   REMOVE ADDON
========================================================= */

window.removeAddon = function(index, addonName) {

  const addonPrices = {

    'Choco chip': 2,
    'Sauce / syrup': 2,
    'Coffee shot': 2.5,
    'Whipping Cream': 2.5
  };

  const item = cart[index];

  item.addons =
    item.addons.filter(
      addon => addon !== addonName
    );

  const addonPrice =
    addonPrices[addonName] || 0;

  item.price =
    Math.max(
      0,
      item.price - addonPrice
    );

  saveCart();

  renderCart();
};

/* =========================================================
   EDIT ITEM
========================================================= */

window.editCartItem = function(index) {

  localStorage.setItem(
    'editingCartItem',
    JSON.stringify({

      item: cart[index],

      index: index,

      fromEdit: true
    })
  );

  window.location.href =
    'menu.html';
};


/* =========================================================
   UPDATE SUMMARY
========================================================= */

function updateSummary() {

  let subtotal = 0;

  cart.forEach(item => {

    subtotal +=
      item.price * item.quantity;
  });

  const sst =
    subtotal * 0.06;

  const total =
    subtotal + sst;

  subtotalPrice.innerText =
    `RM ${subtotal.toFixed(2)}`;

  sstPrice.innerText =
    `RM ${sst.toFixed(2)}`;

  totalPrice.innerText =
    `RM ${total.toFixed(2)}`;
}


/* =========================================================
   CHANGE QUANTITY
========================================================= */

window.changeCartQty = function(index, change) {

  cart[index].quantity += change;

  if (cart[index].quantity <= 0) {

    cart.splice(index, 1);
  }

  saveCart();

  renderCart();
};


/* =========================================================
   REMOVE ITEM
========================================================= */

window.removeCartItem = function(index) {

  cart.splice(index, 1);

  saveCart();

  renderCart();
};


/* =========================================================
   PAYMENT SELECTION
========================================================= */

document
  .querySelectorAll('.payment-card')
  .forEach(card => {

    card.addEventListener('click', () => {

      document
        .querySelectorAll('.payment-card')
        .forEach(c => {

          c.classList.remove('selected');
        });

      card.classList.add('selected');
    });
  });


/* =========================================================
   PICKUP OPTION
========================================================= */

window.selectPickupOption = function(type) {

  const asapBtn =
    document.getElementById('pickup-asap');

  const scheduleBtn =
    document.getElementById('pickup-schedule');

  const scheduleFields =
    document.getElementById('schedule-fields');

  asapBtn.classList.remove('active');

  scheduleBtn.classList.remove('active');

  if (type === 'asap') {

    asapBtn.classList.add('active');

    scheduleFields.style.display = 'none';

  } else {

    scheduleBtn.classList.add('active');

    scheduleFields.style.display = 'block';
  }
};


/* =========================================================
   TIME OPTIONS
========================================================= */

function generateTimeOptions() {

  const select =
    document.getElementById('pickup-time');

  if (!select) return;

  const times = [];

  for (let hour = 8; hour <= 16; hour++) {

    ['00', '30'].forEach(min => {

      if (
        hour === 16
        &&
        min === '30'
      ) return;

      const formatted =
        `${hour.toString().padStart(2,'0')}:${min}`;

      times.push(formatted);
    });
  }

  select.innerHTML =
    `
      <option value="">
        Choose a time...
      </option>
    `;

  times.forEach(time => {

    select.innerHTML += `
      <option value="${time}">
        ${time}
      </option>
    `;
  });
}


/* =========================================================
   VALIDATION
========================================================= */

function validateCheckout() {

  let valid = true;

  const name =
    document.getElementById('customer-name');

  const email =
    document.getElementById('customer-email');

  const phone =
    document.getElementById('customer-phone');

  /* RESET */

  document
    .querySelectorAll('.form-error')
    .forEach(error => {

      error.innerText = '';
    });

  document
    .querySelectorAll('.form-control')
    .forEach(input => {

      input.classList.remove(
        'invalid',
        'valid'
      );
    });

  /* NAME */

  if (name.value.trim() === '') {

    showError(
      name,
      'name-error',
      'Please enter your name.'
    );

    valid = false;

  } else {

    name.classList.add('valid');
  }

  /* EMAIL */

  const emailRegex =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (
    !emailRegex.test(email.value)
  ) {

    showError(
      email,
      'email-error',
      'Enter a valid email.'
    );

    valid = false;

  } else {

    email.classList.add('valid');
  }

  /* PHONE */

  const phoneRegex =
    /^[0-9]{9,12}$/;

  if (
    !phoneRegex.test(phone.value)
  ) {

    showError(
      phone,
      'phone-error',
      'Enter a valid phone number.'
    );

    valid = false;

  } else {

    phone.classList.add('valid');
  }

  return valid;
}


/* =========================================================
   SHOW ERROR
========================================================= */

function showError(
  input,
  errorId,
  message
) {

  input.classList.add('invalid');

  document.getElementById(
    errorId
  ).innerText = message;
}


/* =========================================================
   CHECKOUT
========================================================= */

window.confirmCheckout = function() {

  if (cart.length === 0) {

    alert(
      'Your cart is empty.'
    );

    return;
  }

  if (!validateCheckout()) {

    return;
  }

  alert(
    'Order placed successfully!'
  );

  localStorage.removeItem('cart');

  cart = [];

  renderCart();

  updateCartBadge();

  window.scrollTo({
    top: 0,
    behavior: 'smooth'
  });
};


/* =========================================================
   INITIALIZE
========================================================= */

document.addEventListener(
  'DOMContentLoaded',
  () => {

    generateTimeOptions();

    renderCart();

    updateCartBadge();
  }
);