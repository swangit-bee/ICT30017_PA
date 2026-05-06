const cartItemsContainer =
  document.getElementById('cart-items');

let cart =
  JSON.parse(localStorage.getItem('cart'))
  || [];


/* =========================
   ADDON PRICE MAP
========================= */

const addonPrices = {

  'Choco chip': 2,

  'Sauce / syrup': 2,

  'Coffee shot': 2.5,

  'Whipping Cream': 2.5
};


/* =========================================================
   PICKUP TYPE
========================================================= */

let pickupType = 'asap';


/* =========================
   RENDER CART
========================= */

function renderCart() {

  // EMPTY CART

  if (cart.length === 0) {

    cartItemsContainer.innerHTML = `

      <div class="empty-cart">

        <i class="ph ph-shopping-cart"></i>

        <h3>Your cart is empty</h3>

        <p>
          Add some drinks from the menu
        </p>

        <a
          href="menu.html"
          class="btn btn-primary"
        >
          Browse Menu
        </a>

      </div>
    `;

    document.getElementById(
      'subtotal-price'
    ).innerText = 'RM 0.00';

    document.getElementById(
      'sst-price'
    ).innerText = 'RM 0.00';

    document.getElementById(
      'total-price'
    ).innerText = 'RM 0.00';

    return;
  }

  cartItemsContainer.innerHTML = '';

  let subtotal = 0;

  cart.forEach((item, index) => {

    subtotal +=
      item.price * item.quantity;

    cartItemsContainer.innerHTML += `

      <div class="cart-item">

        <!-- IMAGE -->

        <img
          src="${item.image}"
          class="cart-item-image"
          alt="${item.name}"
        >

        <!-- INFO -->

        <div class="cart-item-info">

          <div class="cart-item-name">
            ${item.name}
          </div>

          <div class="cart-item-price">
            RM ${item.price.toFixed(2)} each
          </div>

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
              item.addons &&
              item.addons.length > 0

                ? item.addons.map(addon => `

                    <span class="cart-tag addon-tag">

                      ${addon}

                      <button
                        class="addon-remove-btn"
                        onclick="
                          removeAddon(
                            ${index},
                            '${addon}'
                          )
                        "
                      >
                        <i class="ph ph-x"></i>
                      </button>

                    </span>

                  `).join('')

                : ''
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

          <div class="qty-control">

            <button
              class="qty-btn"
              onclick="
                changeQty(
                  ${index},
                  -1
                )
              "
            >
              <i class="ph ph-minus"></i>
            </button>

            <span class="qty-val">
              ${item.quantity}
            </span>

            <button
              class="qty-btn"
              onclick="
                changeQty(
                  ${index},
                  1
                )
              "
            >
              <i class="ph ph-plus"></i>
            </button>

          </div>

          <!-- ITEM TOTAL -->

          <div class="item-total">

            RM ${(
              item.price *
              item.quantity
            ).toFixed(2)}

          </div>

          <!-- EDIT -->

          <button
            class="edit-btn"
            onclick="editItem(${index})"
          >

            <i class="ph ph-pencil-simple"></i>

            Edit

          </button>

          <!-- REMOVE -->

          <button
            class="remove-btn"
            onclick="removeItem(${index})"
          >

            <i class="ph ph-trash"></i>

            Remove

          </button>

        </div>

      </div>
    `;
  });


  // TOTALS

  const sst = subtotal * 0.06;

  const total = subtotal + sst;

  document.getElementById(
    'subtotal-price'
  ).innerText =
    `RM ${subtotal.toFixed(2)}`;

  document.getElementById(
    'sst-price'
  ).innerText =
    `RM ${sst.toFixed(2)}`;

  document.getElementById(
    'total-price'
  ).innerText =
    `RM ${total.toFixed(2)}`;
}


/* =========================
   CHANGE QUANTITY
========================= */

function changeQty(index, change) {

  cart[index].quantity += change;

  if (
    cart[index].quantity <= 0
  ) {

    removeItem(index);

    return;
  }

  localStorage.setItem(
    'cart',
    JSON.stringify(cart)
  );

  renderCart();
}


/* =========================
   REMOVE ITEM
========================= */

function removeItem(index) {

  cart.splice(index, 1);

  localStorage.setItem(
    'cart',
    JSON.stringify(cart)
  );

  updateCartBadge();

  renderCart();
}


/* =========================
   REMOVE SINGLE ADDON
========================= */

function removeAddon(
  itemIndex,
  addonName
) {

  const item =
    cart[itemIndex];

  if (!item) return;

  // REMOVE ADDON

  item.addons =
    item.addons.filter(
      addon => addon !== addonName
    );

  // UPDATE PRICE

  item.price =
    Number(
      (
        item.price
        -
        (
          addonPrices[
            addonName
          ] || 0
        )
      ).toFixed(2)
    );

  // SAFETY

  if (item.price < 0) {
    item.price = 0;
  }

  // SAVE

  localStorage.setItem(
    'cart',
    JSON.stringify(cart)
  );

  // RERENDER

  renderCart();
}


/* =========================
   EDIT ITEM
========================= */

function editItem(index) {

  localStorage.setItem(
    'editingCartItem',
    JSON.stringify({

      index: index,

      item: cart[index]
    })
  );

  window.location.href =
    'menu.html';
}


/* =========================
   UPDATE BADGE
========================= */

function updateCartBadge() {

  localStorage.setItem(
    'cartCount',
    cart.length
  );

  const countSpan =
    document.getElementById(
      'global-cart-count'
    );

  if (countSpan) {

    countSpan.innerText =
      cart.length;
  }
}


/* =========================================================
   PICKUP OPTION
========================================================= */

function selectPickupOption(type) {

  pickupType = type;

  const asapBtn =
    document.getElementById(
      'pickup-asap'
    );

  const scheduleBtn =
    document.getElementById(
      'pickup-schedule'
    );

  const scheduleFields =
    document.getElementById(
      'schedule-fields'
    );

  asapBtn.classList.remove(
    'active'
  );

  scheduleBtn.classList.remove(
    'active'
  );

  if (type === 'asap') {

    asapBtn.classList.add(
      'active'
    );

    scheduleFields.style.display =
      'none';
  }

  else {

    scheduleBtn.classList.add(
      'active'
    );

    scheduleFields.style.display =
      'block';
  }
}


/* =========================================================
   GENERATE TIME OPTIONS
========================================================= */

function generatePickupTimes() {

  const select =
    document.getElementById(
      'pickup-time'
    );

  if (!select) return;

  select.innerHTML = `

    <option value="">
      Choose a time...
    </option>
  `;

  let startHour = 8;

  let startMinute = 30;

  while (
    startHour < 16 ||
    (
      startHour === 16 &&
      startMinute <= 30
    )
  ) {

    const hour12 =
      startHour > 12
        ? startHour - 12
        : startHour;

    const ampm =
      startHour >= 12
        ? 'PM'
        : 'AM';

    const minuteText =
      startMinute
        .toString()
        .padStart(2, '0');

    const timeText =
      `${hour12}:${minuteText} ${ampm}`;

    const option =
      document.createElement(
        'option'
      );

    option.value = timeText;

    option.innerText =
      timeText;

    select.appendChild(option);

    startMinute += 30;

    if (startMinute >= 60) {

      startMinute = 0;

      startHour++;
    }
  }
}


/* =========================================================
   VALIDATE WEEKDAY
========================================================= */

function validatePickupDate() {

  const dateInput =
    document.getElementById(
      'pickup-date'
    );

  const error =
    document.getElementById(
      'date-error'
    );

  if (!dateInput) return true;

  error.innerText = '';

  const selectedDate =
    new Date(dateInput.value);

  const day =
    selectedDate.getDay();

  if (
    day === 0 ||
    day === 6
  ) {

    error.innerText =
      'Only Monday-Friday available';

    dateInput.value = '';

    return false;
  }

  return true;
}


/* =========================================================
   CONTACT FORM VALIDATION
========================================================= */

function validateCheckoutForm() {

  const nameInput =
    document.getElementById(
      'customer-name'
    );

  const emailInput =
    document.getElementById(
      'customer-email'
    );

  const phoneInput =
    document.getElementById(
      'customer-phone'
    );

  const nameError =
    document.getElementById(
      'name-error'
    );

  const emailError =
    document.getElementById(
      'email-error'
    );

  const phoneError =
    document.getElementById(
      'phone-error'
    );

  const name =
    nameInput.value.trim();

  const email =
    emailInput.value.trim();

  const phone =
    phoneInput.value.trim();

  let isValid = true;

  [
    nameInput,
    emailInput,
    phoneInput
  ].forEach(input => {

    input.classList.remove(
      'invalid',
      'valid'
    );
  });

  [
    nameError,
    emailError,
    phoneError
  ].forEach(error => {

    error.innerText = '';
  });

  // NAME

  const nameRegex =
    /^[A-Za-z\s]+$/;

  if (!name) {

    nameError.innerText =
      'Name is required';

    nameInput.classList.add(
      'invalid'
    );

    isValid = false;
  }

  else if (name.length < 2) {

    nameError.innerText =
      'Name must be at least 2 characters';

    nameInput.classList.add(
      'invalid'
    );

    isValid = false;
  }

  else if (!nameRegex.test(name)) {

    nameError.innerText =
      'Only letters and spaces allowed';

    nameInput.classList.add(
      'invalid'
    );

    isValid = false;
  }

  else {

    nameInput.classList.add(
      'valid'
    );
  }

  // EMAIL

  const emailRegex =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!email) {

    emailError.innerText =
      'Email is required';

    emailInput.classList.add(
      'invalid'
    );

    isValid = false;
  }

  else if (!emailRegex.test(email)) {

    emailError.innerText =
      'Enter a valid email address';

    emailInput.classList.add(
      'invalid'
    );

    isValid = false;
  }

  else {

    emailInput.classList.add(
      'valid'
    );
  }

  // PHONE

  const phoneRegex =
    /^01\d{8,9}$/;

  if (!phone) {

    phoneError.innerText =
      'Phone number is required';

    phoneInput.classList.add(
      'invalid'
    );

    isValid = false;
  }

  else if (!phoneRegex.test(phone)) {

    phoneError.innerText =
      'Enter valid Malaysian phone number';

    phoneInput.classList.add(
      'invalid'
    );

    isValid = false;
  }

  else {

    phoneInput.classList.add(
      'valid'
    );
  }

  return isValid;
}


/* =========================================================
   CONFIRM CHECKOUT
========================================================= */

function confirmCheckout() {

  // FORM VALIDATION

  if (!validateCheckoutForm()) {
    return;
  }

  // EMPTY CART

  if (cart.length === 0) {

    alert(
      'Your cart is empty'
    );

    return;
  }

  // PICKUP VALIDATION

  if (pickupType === 'schedule') {

    const date =
      document.getElementById(
        'pickup-date'
      ).value;

    const time =
      document.getElementById(
        'pickup-time'
      ).value;

    const dateError =
      document.getElementById(
        'date-error'
      );

    const timeError =
      document.getElementById(
        'time-error'
      );

    dateError.innerText = '';

    timeError.innerText = '';

    let pickupValid = true;

    if (!date) {

      dateError.innerText =
        'Please select a date';

      pickupValid = false;
    }

    if (!time) {

      timeError.innerText =
        'Please select a time';

      pickupValid = false;
    }

    if (!pickupValid) {
      return;
    }
  }

  // SUCCESS

  alert(
    'Order placed successfully!'
  );

  // CLEAR CART

  localStorage.removeItem(
    'cart'
  );

  localStorage.removeItem(
    'cartCount'
  );

  // REDIRECT

  window.location.href =
    'index.html';
}


/* =========================================================
   INITIAL LOAD
========================================================= */

document.addEventListener(
  'DOMContentLoaded',
  () => {

    renderCart();

    generatePickupTimes();

    const dateInput =
      document.getElementById(
        'pickup-date'
      );

    if (dateInput) {

      const today =
        new Date();

      const yyyy =
        today.getFullYear();

      const mm =
        String(
          today.getMonth() + 1
        ).padStart(2, '0');

      const dd =
        String(
          today.getDate()
        ).padStart(2, '0');

      dateInput.min =
        `${yyyy}-${mm}-${dd}`;

      dateInput.addEventListener(
        'change',
        validatePickupDate
      );
    }
  }
);