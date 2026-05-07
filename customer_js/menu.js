/* =========================================================
   CART + MODAL SYSTEM
========================================================= */

// =============================
// STORAGE
// =============================

let cart =
  JSON.parse(localStorage.getItem('cart'))
  || [];


// =============================
// MODAL VARIABLES
// =============================

let modalHotPrice = 0;

let modalColdPrice = 0;

let selectedTemp = "hot";

let modalMilkPrice = 0;

let modalAddonPrice = 0;

let modalQty = 1;

let selectedMilk = 'Fresh Milk';

let selectedAddons = [];

let currentDrinkCategory = '';

let hasTemperatureOption = true;

function getModalNotesInput() {

  return (
    document.getElementById('modal-notes')
    ||
    document.querySelector('.special-instructions')
  );
}


// =============================
// OPEN MODAL
// =============================

window.openDrinkModal = function(event) {

  const card =
    event.target.closest('.drink-card');

  if (!card) return;

  const btn =
    card.querySelector('.btn-icon');

  const name =
    card.querySelector('.drink-name')
      .innerText;

  // =============================
  // RESET VALUES
  // =============================

  selectedTemp = "hot";

  modalMilkPrice = 0;

  modalAddonPrice = 0;

  modalQty = 1;

  selectedMilk = 'Fresh Milk';

  selectedAddons = [];

  // RESET NOTES

  const notesInput =
    getModalNotesInput();

  if (notesInput) {
    notesInput.value = '';
  }

  // =============================
  // PRICE
  // =============================

  modalHotPrice =
    parseFloat(btn.dataset.hot);

  modalColdPrice =
    parseFloat(btn.dataset.cold);

  // HANDLE SINGLE TEMP DRINKS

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

  // =============================
  // MODAL TEXT
  // =============================

  document.getElementById(
    'modal-drink-name'
  ).innerText = name;

  document.getElementById(
    'modal-qty'
  ).innerText = modalQty;

  // =============================
  // IMAGE
  // =============================

  const imageContainer =
    card.querySelector(
      '.drink-image-container'
    );

  const modalImg =
    document.getElementById(
      'modal-image'
    );

  const cardImg =
    imageContainer.querySelector('img');

  if (cardImg && modalImg) {

    modalImg.src = cardImg.src;

    modalImg.alt = name;
  }

  // =============================
  // CATEGORY
  // =============================

  currentDrinkCategory =
    card.querySelector('.drink-category')
      ?.innerText
      .trim()
      .toLowerCase();

  // ONLY THESE HAVE HOT/COLD

  const tempCategories = [
    'coffee',
    'non-coffee',
    'tea'
  ];

  hasTemperatureOption =
    tempCategories.includes(
      currentDrinkCategory
    );

  const tempSection =
    document.getElementById(
      'modal-temp-section'
    );

  // =============================
  // TEMPERATURE LOGIC
  // =============================

  if (hasTemperatureOption) {

    tempSection.style.display = '';

    selectedTemp = 'hot';

    tempSection
      .querySelectorAll('.option-btn')
      .forEach(btn => {
        btn.classList.remove('active');
      });

    const hotBtn = Array.from(
      tempSection.querySelectorAll(
        '.option-btn'
      )
    ).find(btn =>
      btn.innerText
        .trim()
        .toLowerCase() === 'hot'
    );

    if (hotBtn) {
      hotBtn.classList.add('active');
    }

  } else {

    tempSection.style.display = 'none';

    selectedTemp = 'cold';
  }

  // =============================
  // RESET MILK OPTIONS
  // =============================

  document.querySelectorAll(
    '.option-section .option-btn'
  ).forEach(btn => {

    if (
      btn.innerText.includes(
        'Fresh Milk'
      )
    ) {

      btn.classList.add('active');

    } else if (
      !btn.classList.contains(
        'toggle-btn'
      )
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

  // =============================
  // UPDATE PRICE
  // =============================

  updateModalPrice();

  // =============================
  // OPEN MODAL
  // =============================

  const modalContainer =
    document.querySelector(
      '.modal-container'
    );

  if (modalContainer) {
    modalContainer.scrollTop = 0;
  }

  document.getElementById(
    'drink-modal'
  ).classList.add('show');
};


// =============================
// TEMPERATURE
// =============================

window.selectTemp = function(
  btn,
  type
) {

  selectedTemp = type;

  btn.parentElement
    .querySelectorAll('.option-btn')
    .forEach(b => {
      b.classList.remove('active');
    });

  btn.classList.add('active');

  updateModalPrice();
};


// =============================
// MILK
// =============================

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

    selectedMilk =
      btn.innerText.trim();

    modalMilkPrice =
      extraPrice || 0;
  }

  updateModalPrice();
};


// =============================
// ADDONS
// =============================

window.toggleAddon = function(
  btn,
  addonName,
  price
) {

  btn.classList.toggle('active');

  // ADD
  if (
    btn.classList.contains('active')
  ) {

    if (
      !selectedAddons.includes(
        addonName
      )
    ) {

      selectedAddons.push(
        addonName
      );

      modalAddonPrice += price;
    }

  }

  // REMOVE
  else {

    selectedAddons =
      selectedAddons.filter(
        addon => addon !== addonName
      );

    modalAddonPrice -= price;
  }

  updateModalPrice();
};


// =============================
// QUANTITY
// =============================

window.changeModalQty = function(change) {

  modalQty =
    Math.max(
      1,
      modalQty + change
    );

  document.getElementById(
    'modal-qty'
  ).innerText = modalQty;

  updateModalPrice();
};


// =============================
// PRICE
// =============================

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


// =============================
// CLOSE MODAL
// =============================

window.closeDrinkModal = function() {

  document.getElementById(
    'drink-modal'
  ).classList.remove('show');
};


// =============================
// IMAGE LIGHTBOX
// =============================

window.openImageLightbox = function(event) {

  if (event) {
    event.stopPropagation();
  }

  const modalImg =
    document.getElementById(
      'modal-image'
    );

  const lightbox =
    document.getElementById(
      'image-lightbox'
    );

  const lightboxImg =
    document.getElementById(
      'lightbox-image'
    );

  if (
    !modalImg
    ||
    !lightbox
    ||
    !lightboxImg
    ||
    !modalImg.src
  ) {
    return;
  }

  lightboxImg.src = modalImg.src;

  lightboxImg.alt =
    modalImg.alt || 'Product Image';

  lightbox.classList.add('show');
};

window.closeImageLightbox = function(event) {

  if (event) {

    const clickedOverlay =
      event.currentTarget
      &&
      event.currentTarget.id === 'image-lightbox';

    const clickedCloseBtn =
      event.target
      &&
      event.target.closest
      &&
      event.target.closest('.lightbox-close');

    if (!clickedOverlay && !clickedCloseBtn) {
      return;
    }
  }

  const lightbox =
    document.getElementById(
      'image-lightbox'
    );

  const lightboxImg =
    document.getElementById(
      'lightbox-image'
    );

  if (lightbox) {
    lightbox.classList.remove('show');
  }

  if (lightboxImg) {
    lightboxImg.src = '';
    lightboxImg.alt = 'Product Image';
  }
};


// =============================
// ADD TO CART
// =============================

window.confirmAddToCart = function() {

  const drinkName =
    document.getElementById(
      'modal-drink-name'
    ).innerText;

  const drinkImage =
    document.getElementById(
      'modal-image'
    ).src;

  const basePrice =
    selectedTemp === 'hot'
      ? modalHotPrice
      : modalColdPrice;

  const finalPrice =
    (
      basePrice
      +
      modalMilkPrice
      +
      modalAddonPrice
    );

  const notes =
    getModalNotesInput()?.value || '';

  const cartItem = {

    id: Date.now(),

    name: drinkName,

    image: drinkImage,

    quantity: modalQty,

    temperature:
      hasTemperatureOption
        ? (
            selectedTemp === 'hot'
              ? 'Hot'
              : 'Cold'
          )
        : null,

    milk: selectedMilk,

    addons: [...selectedAddons],

    notes: notes,

    price: Number(
      finalPrice.toFixed(2)
    )
  };

  cart.push(cartItem);

  // SAVE

  localStorage.setItem(
    'cart',
    JSON.stringify(cart)
  );
  
  // UPDATE FLOATING CART
  updateFloatingCart();

  // UPDATE BADGE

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

  // CLOSE MODAL

  closeDrinkModal();

  // TOAST

  const toast =
    document.getElementById(
      'cart-toast'
    );

  if (toast) {

    toast.classList.add('show');

    setTimeout(() => {
      toast.classList.remove('show');
    }, 2000);
  }
};
/* =========================================================
   EDIT EXISTING CART ITEM
========================================================= */

document.addEventListener(
  'DOMContentLoaded',
  () => {

    const editingData =
      JSON.parse(
        localStorage.getItem(
          'editingCartItem'
        )
      );

    if (!editingData) {

      updateFloatingCart();

      return;
    }

    const item =
      editingData.item;

    // FIND MATCHING DRINK CARD

    const cards =
      document.querySelectorAll(
        '.drink-card'
      );

    cards.forEach(card => {

      const cardName =
        card.querySelector(
          '.drink-name'
        ).innerText;

      if (cardName === item.name) {

        // OPEN MODAL

        window.openDrinkModal({
          target: card
        });

        // REMOVE OLD ITEM

        cart.splice(
          editingData.index,
          1
        );

        localStorage.setItem(
          'cart',
          JSON.stringify(cart)
        );

        // =========================
        // RESTORE QUANTITY
        // =========================

        modalQty =
          item.quantity || 1;

        document.getElementById(
          'modal-qty'
        ).innerText =
          modalQty;

        // =========================
        // RESTORE TEMPERATURE
        // =========================

        if (item.temperature) {

          selectedTemp =
            item.temperature
              .toLowerCase();

          document
            .querySelectorAll(
              '#modal-temp-section .option-btn'
            )
            .forEach(btn => {

              btn.classList.remove(
                'active'
              );

              if (
                btn.innerText
                  .trim()
                  .toLowerCase()
                === selectedTemp
              ) {

                btn.classList.add(
                  'active'
                );
              }
            });
        }

        // =========================
        // RESTORE MILK
        // =========================

        selectedMilk =
          item.milk
          || 'Fresh Milk';

        modalMilkPrice = 0;

        document
          .querySelectorAll(
            '.option-section .option-btn'
          )
          .forEach(btn => {

            // SKIP ADDON BUTTONS

            if (
              btn.classList.contains(
                'toggle-btn'
              )
            ) return;

            btn.classList.remove(
              'active'
            );

            if (
              btn.innerText.includes(
                selectedMilk
              )
            ) {

              btn.classList.add(
                'active'
              );

              // RESTORE MILK PRICE

              if (
                selectedMilk.includes(
                  'Oatmilk'
                )
                ||
                selectedMilk.includes(
                  'Coconut'
                )
              ) {

                modalMilkPrice = 2;
              }
            }
          });

        // =========================
        // RESTORE ADDONS
        // =========================

        selectedAddons =
          item.addons || [];

        modalAddonPrice = 0;

        const addonPrices = {

          'Choco chip': 2,

          'Sauce / syrup': 2,

          'Coffee shot': 2.5,

          'Whipping Cream': 2.5
        };

        document
          .querySelectorAll(
            '.toggle-btn'
          )
          .forEach(btn => {

            btn.classList.remove(
              'active'
            );

            const btnText =
              btn.innerText.trim();

            selectedAddons
              .forEach(addon => {

                if (
                  btnText.includes(
                    addon
                  )
                ) {

                  btn.classList.add(
                    'active'
                  );

                  modalAddonPrice +=
                    Number(
                      addonPrices[
                        addon
                      ] || 0
                    );
                }
              });
          });

        // =========================
        // RESTORE NOTES
        // =========================

        const notesInput =
          getModalNotesInput();

        if (notesInput) {

          notesInput.value =
            item.notes || '';
        }

        // =========================
        // UPDATE PRICE
        // =========================

        updateModalPrice();

        // CLEAR STORAGE

        localStorage.removeItem(
          'editingCartItem'
        );
      }
    });

    // INITIAL FLOATING CART

    updateFloatingCart();
  }
);


/* =========================================================
   FLOATING CART BUTTON
========================================================= */

function updateFloatingCart() {

  const floatingBtn =
    document.getElementById(
      'floating-cart-btn'
    );

  const floatingCount =
    document.getElementById(
      'floating-cart-count'
    );

  const floatingTotal =
    document.getElementById(
      'floating-cart-total'
    );

  if (
    !floatingBtn ||
    !floatingCount ||
    !floatingTotal
  ) return;

  // HIDE IF EMPTY

  if (cart.length === 0) {

    floatingBtn.classList.remove(
      'show'
    );

    return;
  }

  // SHOW BUTTON

  floatingBtn.classList.add(
    'show'
  );

  // TOTAL ITEMS

  let totalItems = 0;

  // TOTAL PRICE

  let totalPrice = 0;

  cart.forEach(item => {

    totalItems += item.quantity;

    totalPrice +=
      item.price * item.quantity;
  });

  // UPDATE UI

  floatingCount.innerText =
    `${totalItems} Item${
      totalItems > 1 ? 's' : ''
    }`;

  floatingTotal.innerText =
    `RM ${totalPrice.toFixed(2)}`;
}


// =============================
// HTML HANDLER ALIASES
// =============================

window.decreaseQty = function() {
  window.changeModalQty(-1);
};

window.increaseQty = function() {
  window.changeModalQty(1);
};

window.addToCart = function() {
  window.confirmAddToCart();
};
