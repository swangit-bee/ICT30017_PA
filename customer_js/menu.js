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

let modalBlendedPrice = 0;

let selectedTemp = "hot";

let modalMilkPrice = 0;

let modalAddonPrice = 0;

let modalQty = 1;

let selectedMilk = 'Fresh Milk';

let selectedAddons = [];

let currentDrinkCategory = '';

let hasTemperatureOption = true;


// =============================
// NOTES INPUT
// =============================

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

  // RESET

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
  // PRICES
  // =============================

  modalHotPrice =
    parseFloat(btn.dataset.hot);

  modalColdPrice =
    parseFloat(btn.dataset.cold);

  modalBlendedPrice =
    parseFloat(btn.dataset.blended);

  // HANDLE HOT/COLD FALLBACK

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

  // BLENDED ONLY

  if (
    isNaN(modalHotPrice)
    &&
    isNaN(modalColdPrice)
    &&
    !isNaN(modalBlendedPrice)
  ) {

    selectedTemp = 'blended';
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

  const tempCategories = [
    'coffee',
    'non-coffee',
    'tea',
    'new drinks'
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
  // TEMPERATURE BUTTONS
  // =============================

  if (hasTemperatureOption) {

    tempSection.style.display = '';

    const hotBtn =
      document.getElementById('temp-hot');

    const coldBtn =
      document.getElementById('temp-cold');

    const blendedBtn =
      document.getElementById('temp-blended');

    [hotBtn, coldBtn, blendedBtn]
      .forEach(btn => {

        btn.classList.remove('active');

        btn.style.display = 'none';
      });

    // HOT

    if (!isNaN(modalHotPrice)) {

      hotBtn.style.display = 'flex';
    }

    // COLD

    if (!isNaN(modalColdPrice)) {

      coldBtn.style.display = 'flex';
    }

    // BLENDED

    if (!isNaN(modalBlendedPrice)) {

      blendedBtn.style.display = 'flex';
    }

    // DEFAULT ACTIVE

    if (!isNaN(modalHotPrice)) {

      selectedTemp = 'hot';

      hotBtn.classList.add('active');

    } else if (!isNaN(modalColdPrice)) {

      selectedTemp = 'cold';

      coldBtn.classList.add('active');

    } else {

      selectedTemp = 'blended';

      blendedBtn.classList.add('active');
    }

  } else {

    tempSection.style.display = 'none';
  }

  // =============================
  // RESET MILK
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

  updateModalPrice();

  // OPEN MODAL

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

  if (
    btn.classList.contains('active')
  ) {

    if (
      !selectedAddons.includes(addonName)
    ) {

      selectedAddons.push(addonName);

      modalAddonPrice += price;
    }

  } else {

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
// UPDATE PRICE
// =============================

function updateModalPrice() {

  let base = 0;

  if (selectedTemp === 'hot') {

    base = modalHotPrice;

  } else if (selectedTemp === 'cold') {

    base = modalColdPrice;

  } else {

    base = modalBlendedPrice;
  }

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
    total.toFixed(2);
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
// HTML HANDLER ALIASES
// =============================
/* =============================
   EDIT CART ITEM
============================= */

function loadEditingCartItem() {

  const editingData =
    localStorage.getItem(
      'editingCartItem'
    );

  if (!editingData) return;

  const parsed =
    JSON.parse(editingData);

  const item =
    parsed.item;

  /* FIND CARD */

  const drinkCards =
    document.querySelectorAll(
      '.drink-card'
    );

  let matchedCard = null;

  drinkCards.forEach(card => {

    const cardName =
      card.querySelector(
        '.drink-name'
      )?.innerText.trim();

    if (cardName === item.name) {

      matchedCard = card;
    }
  });

  if (!matchedCard) return;

  /* SHOW SECTION */

  const category =
    matchedCard.querySelector(
      '.drink-category'
    )?.innerText
      .trim()
      .toLowerCase();

  document
    .querySelectorAll('.menu-section')
    .forEach(section => {

      section.style.display = 'none';
    });

  const section =
    matchedCard.closest(
      '.menu-section'
    );

  if (section) {

    section.style.display = 'block';
  }

  /* ACTIVE CATEGORY */

  document
    .querySelectorAll(
      '.category-btn'
    )
    .forEach(btn => {

      btn.classList.remove('active');

      if (
        btn.dataset.category ===
        section?.id
      ) {

        btn.classList.add('active');
      }
    });

  /* SCROLL */

  setTimeout(() => {

    matchedCard.scrollIntoView({

      behavior: 'smooth',

      block: 'center'
    });

  }, 250);

  /* OPEN MODAL */

  setTimeout(() => {

    const fakeEvent = {

      target:
        matchedCard.querySelector(
          '.btn-icon'
        )
    };

    openDrinkModal(fakeEvent);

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

let modalBlendedPrice = 0;

let selectedTemp = "hot";

let modalMilkPrice = 0;

let modalAddonPrice = 0;

let modalQty = 1;

let selectedMilk = 'Fresh Milk';

let selectedAddons = [];

let currentDrinkCategory = '';

let hasTemperatureOption = true;


// =============================
// NOTES INPUT
// =============================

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

  // RESET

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
  // PRICES
  // =============================

  modalHotPrice =
    parseFloat(btn.dataset.hot);

  modalColdPrice =
    parseFloat(btn.dataset.cold);

  modalBlendedPrice =
    parseFloat(btn.dataset.blended);

  // HANDLE HOT/COLD FALLBACK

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

  // BLENDED ONLY

  if (
    isNaN(modalHotPrice)
    &&
    isNaN(modalColdPrice)
    &&
    !isNaN(modalBlendedPrice)
  ) {

    selectedTemp = 'blended';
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

  const tempCategories = [
    'coffee',
    'non-coffee',
    'tea',
    'new drinks'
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
  // TEMPERATURE BUTTONS
  // =============================

  if (hasTemperatureOption) {

    tempSection.style.display = '';

    const hotBtn =
      document.getElementById('temp-hot');

    const coldBtn =
      document.getElementById('temp-cold');

    const blendedBtn =
      document.getElementById('temp-blended');

    [hotBtn, coldBtn, blendedBtn]
      .forEach(btn => {

        btn.classList.remove('active');

        btn.style.display = 'none';
      });

    // HOT

    if (!isNaN(modalHotPrice)) {

      hotBtn.style.display = 'flex';
    }

    // COLD

    if (!isNaN(modalColdPrice)) {

      coldBtn.style.display = 'flex';
    }

    // BLENDED

    if (!isNaN(modalBlendedPrice)) {

      blendedBtn.style.display = 'flex';
    }

    // DEFAULT ACTIVE

    if (!isNaN(modalHotPrice)) {

      selectedTemp = 'hot';

      hotBtn.classList.add('active');

    } else if (!isNaN(modalColdPrice)) {

      selectedTemp = 'cold';

      coldBtn.classList.add('active');

    } else {

      selectedTemp = 'blended';

      blendedBtn.classList.add('active');
    }

  } else {

    tempSection.style.display = 'none';
  }

  // =============================
  // RESET MILK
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

  updateModalPrice();

  // OPEN MODAL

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

  if (
    btn.classList.contains('active')
  ) {

    if (
      !selectedAddons.includes(addonName)
    ) {

      selectedAddons.push(addonName);

      modalAddonPrice += price;
    }

  } else {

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
// UPDATE PRICE
// =============================

function updateModalPrice() {

  let base = 0;

  if (selectedTemp === 'hot') {

    base = modalHotPrice;

  } else if (selectedTemp === 'cold') {

    base = modalColdPrice;

  } else {

    base = modalBlendedPrice;
  }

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
    total.toFixed(2);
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
// HTML HANDLER ALIASES
// =============================
/* =============================
   EDIT CART ITEM
============================= */

function loadEditingCartItem() {

  const editingData =
    localStorage.getItem(
      'editingCartItem'
    );

  if (!editingData) return;

  const parsed =
    JSON.parse(editingData);

  const item =
    parsed.item;

  /* FIND CARD */

  const drinkCards =
    document.querySelectorAll(
      '.drink-card'
    );

  let matchedCard = null;

  drinkCards.forEach(card => {

    const cardName =
      card.querySelector(
        '.drink-name'
      )?.innerText.trim();

    if (cardName === item.name) {

      matchedCard = card;
    }
  });

  if (!matchedCard) return;

  /* SHOW SECTION */

  const category =
    matchedCard.querySelector(
      '.drink-category'
    )?.innerText
      .trim()
      .toLowerCase();

  document
    .querySelectorAll('.menu-section')
    .forEach(section => {

      section.style.display = 'none';
    });

  const section =
    matchedCard.closest(
      '.menu-section'
    );

  if (section) {

    section.style.display = 'block';
  }

  /* ACTIVE CATEGORY */

  document
    .querySelectorAll(
      '.category-btn'
    )
    .forEach(btn => {

      btn.classList.remove('active');

      if (
        btn.dataset.category ===
        section?.id
      ) {

        btn.classList.add('active');
      }
    });

  /* SCROLL */

  setTimeout(() => {

    matchedCard.scrollIntoView({

      behavior: 'smooth',

      block: 'center'
    });

  }, 250);

  /* OPEN MODAL */

  setTimeout(() => {

    const fakeEvent = {

      target:
        matchedCard.querySelector(
          '.btn-icon'
        )
    };

    openDrinkModal(fakeEvent);

 /* =============================
   RESET TEMPERATURE
============================= */

document
  .querySelectorAll(
    '#modal-temp-section .option-btn'
  )
  .forEach(btn => {

    btn.classList.remove('active');
  });

/* =============================
   LOAD SAVED TEMPERATURE
============================= */

if (item.temperature) {

  const temp =
    item.temperature
      .trim()
      .toLowerCase();

  const tempBtn =
    document.getElementById(
      `temp-${temp}`
    );

  if (tempBtn) {

    /* REMOVE ACTIVE FROM OTHERS */

    tempBtn.parentElement
      .querySelectorAll('.option-btn')
      .forEach(btn => {

        btn.classList.remove('active');
      });

    /* ACTIVATE SAVED TEMP */

    tempBtn.classList.add('active');

    /* UPDATE STATE */

    selectedTemp = temp;
  }
}
/* =============================
   FORCE PRICE RECALCULATION
============================= */

updateModalPrice();

   /* =============================
   RESET MILK
============================= */

modalMilkPrice = 0;

document
  .querySelectorAll(
    '.option-section .option-btn'
  )
  .forEach(btn => {

    if (
      !btn.classList.contains(
        'toggle-btn'
      )
    ) {

      btn.classList.remove('active');
    }
  });

/* =============================
   LOAD SAVED MILK
============================= */

document
  .querySelectorAll(
    '.option-section .option-btn'
  )
  .forEach(btn => {

    if (
      btn.innerText.trim()
      === item.milk
    ) {

      btn.classList.add('active');

      selectedMilk =
        item.milk;

      modalMilkPrice =
        parseFloat(
          btn.dataset.price
        ) || 0;
    }
  });

    /* =============================
   RESET ADDONS FIRST
============================= */

selectedAddons = [];

modalAddonPrice = 0;

document
  .querySelectorAll(
    '.toggle-btn'
  )
  .forEach(btn => {

    btn.classList.remove('active');
  });

/* =============================
   LOAD SAVED ADDONS
============================= */

document
  .querySelectorAll(
    '.toggle-btn'
  )
  .forEach(btn => {

    const addonText =
      btn.innerText.trim();

    const addonPrice =
      parseFloat(
        btn.dataset.price
      ) || 0;

    if (
      item.addons.includes(
        addonText
      )
    ) {

      btn.classList.add('active');

      selectedAddons.push(
        addonText
      );

      modalAddonPrice +=
        addonPrice;
    }
  });

    /* NOTES */

    const notesInput =
      document.getElementById(
        'modal-notes'
      );

    if (
      notesInput &&
      item.notes
    ) {

      notesInput.value =
        item.notes;
    }

    /* QUANTITY */

    modalQty =
      item.quantity || 1;

    document.getElementById(
      'modal-qty'
    ).innerText =
      modalQty;

    updateModalPrice();

  }, 500);
}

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

  let basePrice = 0;

  /* =============================
     TEMPERATURE PRICE
  ============================= */

  if (selectedTemp === 'hot') {

    basePrice = modalHotPrice;

  } else if (selectedTemp === 'cold') {

    basePrice = modalColdPrice;

  } else {

    basePrice = modalBlendedPrice;
  }

  /* =============================
     FINAL PRICE
  ============================= */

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

  /* =============================
     CART ITEM
  ============================= */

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
              : selectedTemp === 'cold'
                ? 'Cold'
                : 'Blended'
          )
        : null,

    milk: selectedMilk,

    addons: [...selectedAddons],

    notes: notes,

    price: Number(
      finalPrice.toFixed(2)
    )
  };

  /* =============================
     CHECK EDIT MODE
  ============================= */

  const editingData =
    localStorage.getItem(
      'editingCartItem'
    );

  if (editingData) {

    const parsed =
      JSON.parse(editingData);

    /* REPLACE OLD ITEM */

    cart[parsed.index] = cartItem;

    /* REMOVE EDIT STATE */

    localStorage.removeItem(
      'editingCartItem'
    );

  } else {

    /* NORMAL ADD */

    cart.push(cartItem);
  }

  /* =============================
     SAVE CART
  ============================= */

  localStorage.setItem(
    'cart',
    JSON.stringify(cart)
  );

  updateFloatingCart();

  /* =============================
     UPDATE BADGE
  ============================= */

  const countSpan =
    document.getElementById(
      'global-cart-count'
    );

  if (countSpan) {

    const totalItems =
      cart.reduce(
        (sum, item) =>
          sum + item.quantity,
        0
      );

    countSpan.innerText =
      totalItems;
  }

  /* =============================
     CLOSE MODAL
  ============================= */

  closeDrinkModal();

  /* =============================
     TOAST
  ============================= */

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

  /* =============================
     RETURN TO CART
  ============================= */

  if (editingData) {

    setTimeout(() => {

      window.location.href =
        'cart.html';

    }, 500);
  }
};

// =============================
// FLOATING CART
// =============================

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

  if (cart.length === 0) {

    floatingBtn.classList.remove('show');

    return;
  }

  floatingBtn.classList.add('show');

  let totalItems = 0;

  let totalPrice = 0;

  cart.forEach(item => {

    totalItems += item.quantity;

    totalPrice +=
      item.price * item.quantity;
  });

  floatingCount.innerText =
    `${totalItems} Item${
      totalItems > 1 ? 's' : ''
    }`;

  floatingTotal.innerText =
    `RM ${totalPrice.toFixed(2)}`;
}


// =============================
// CATEGORY FILTER
// =============================

document
  .querySelectorAll('.category-btn')
  .forEach(btn => {

    btn.addEventListener('click', () => {

      const category =
        btn.dataset.category;

      // ACTIVE

      document
        .querySelectorAll('.category-btn')
        .forEach(b => {

          b.classList.remove('active');
        });

      btn.classList.add('active');

      // HIDE ALL

      document
        .querySelectorAll('.menu-section')
        .forEach(section => {

          section.style.display = 'none';
        });

      // SHOW TARGET

      if (category === 'all') {

        // SHOW ALL SECTIONS

        document
          .querySelectorAll('.menu-section')
          .forEach(section => {

            section.style.display = 'block';
          });

      } else {

        const activeSection =
          document.getElementById(category);

        if (activeSection) {

          activeSection.style.display = 'block';
        }
      }
    });
  });


// =============================
// INITIALIZE
// =============================

document.addEventListener(
  'DOMContentLoaded',
  () => {

    updateFloatingCart();

    loadEditingCartItem();

    // INITIALIZE ACTIVE CATEGORY

    document
      .querySelectorAll('.menu-section')
      .forEach(section => {

        section.style.display = 'none';
      });

    // FIND ACTIVE BUTTON

    const activeBtn =
      document.querySelector('.category-btn.active');

    if (activeBtn) {

      const activeCategory =
        activeBtn.dataset.category;

      if (activeCategory === 'all') {

        document
          .querySelectorAll('.menu-section')
          .forEach(section => {

            section.style.display = 'block';
          });

      } else {

        const activeSection =
          document.getElementById(activeCategory);

        if (activeSection) {

          activeSection.style.display = 'block';
        }
      }
    }
  }
);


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
/* ================================
   MENU SEARCH
================================ */

const searchInput = document.getElementById('menu-search');

const noResults = document.getElementById('no-results');

if (searchInput) {

  searchInput.addEventListener('input', function () {

    const searchValue = this.value.trim().toLowerCase();

    const drinkCards = document.querySelectorAll('.drink-card');

    let visibleCount = 0;

    drinkCards.forEach(card => {

      const drinkName = card
        .querySelector('.drink-name')
        .textContent
        .toLowerCase();

      const drinkCategory = card
        .querySelector('.drink-category')
        .textContent
        .toLowerCase();

      const isMatch =
        drinkName.includes(searchValue) ||
        drinkCategory.includes(searchValue);

      if (isMatch) {

        card.classList.remove('hidden');

        visibleCount++;

      } else {

        card.classList.add('hidden');
      }

    });

    /* SHOW / HIDE EMPTY MESSAGE */

    if (visibleCount === 0) {

      noResults.classList.add('show');

    } else {

      noResults.classList.remove('show');
    }

  });

}


   /* =============================
   RESET MILK
============================= */

modalMilkPrice = 0;

document
  .querySelectorAll(
    '.option-section .option-btn'
  )
  .forEach(btn => {

    if (
      !btn.classList.contains(
        'toggle-btn'
      )
    ) {

      btn.classList.remove('active');
    }
  });

/* =============================
   LOAD SAVED MILK
============================= */

document
  .querySelectorAll(
    '.option-section .option-btn'
  )
  .forEach(btn => {

    if (
      btn.innerText.trim()
      === item.milk
    ) {

      btn.classList.add('active');

      selectedMilk =
        item.milk;

      modalMilkPrice =
        parseFloat(
          btn.dataset.price
        ) || 0;
    }
  });

    /* =============================
   RESET ADDONS FIRST
============================= */

selectedAddons = [];

modalAddonPrice = 0;

document
  .querySelectorAll(
    '.toggle-btn'
  )
  .forEach(btn => {

    btn.classList.remove('active');
  });

/* =============================
   LOAD SAVED ADDONS
============================= */

document
  .querySelectorAll(
    '.toggle-btn'
  )
  .forEach(btn => {

    const addonText =
      btn.innerText.trim();

    const addonPrice =
      parseFloat(
        btn.dataset.price
      ) || 0;

    if (
      item.addons.includes(
        addonText
      )
    ) {

      btn.classList.add('active');

      selectedAddons.push(
        addonText
      );

      modalAddonPrice +=
        addonPrice;
    }
  });

    /* NOTES */

    const notesInput =
      document.getElementById(
        'modal-notes'
      );

    if (
      notesInput &&
      item.notes
    ) {

      notesInput.value =
        item.notes;
    }

    /* QUANTITY */

    modalQty =
      item.quantity || 1;

    document.getElementById(
      'modal-qty'
    ).innerText =
      modalQty;

    updateModalPrice();

  }, 500);
}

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

  let basePrice = 0;

  /* =============================
     TEMPERATURE PRICE
  ============================= */

  if (selectedTemp === 'hot') {

    basePrice = modalHotPrice;

  } else if (selectedTemp === 'cold') {

    basePrice = modalColdPrice;

  } else {

    basePrice = modalBlendedPrice;
  }

  /* =============================
     FINAL PRICE
  ============================= */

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

  /* =============================
     CART ITEM
  ============================= */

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
              : selectedTemp === 'cold'
                ? 'Cold'
                : 'Blended'
          )
        : null,

    milk: selectedMilk,

    addons: [...selectedAddons],

    notes: notes,

    price: Number(
      finalPrice.toFixed(2)
    )
  };

  /* =============================
     CHECK EDIT MODE
  ============================= */

  const editingData =
    localStorage.getItem(
      'editingCartItem'
    );

  if (editingData) {

    const parsed =
      JSON.parse(editingData);

    /* REPLACE OLD ITEM */

    cart[parsed.index] = cartItem;

    /* REMOVE EDIT STATE */

    localStorage.removeItem(
      'editingCartItem'
    );

  } else {

    /* NORMAL ADD */

    cart.push(cartItem);
  }

  /* =============================
     SAVE CART
  ============================= */

  localStorage.setItem(
    'cart',
    JSON.stringify(cart)
  );

  updateFloatingCart();

  /* =============================
     UPDATE BADGE
  ============================= */

  const countSpan =
    document.getElementById(
      'global-cart-count'
    );

  if (countSpan) {

    const totalItems =
      cart.reduce(
        (sum, item) =>
          sum + item.quantity,
        0
      );

    countSpan.innerText =
      totalItems;
  }

  /* =============================
     CLOSE MODAL
  ============================= */

  closeDrinkModal();

  /* =============================
     TOAST
  ============================= */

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

  /* =============================
     RETURN TO CART
  ============================= */

  if (editingData) {

    setTimeout(() => {

      window.location.href =
        'cart.html';

    }, 500);
  }
};

// =============================
// FLOATING CART
// =============================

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

  if (cart.length === 0) {

    floatingBtn.classList.remove('show');

    return;
  }

  floatingBtn.classList.add('show');

  let totalItems = 0;

  let totalPrice = 0;

  cart.forEach(item => {

    totalItems += item.quantity;

    totalPrice +=
      item.price * item.quantity;
  });

  floatingCount.innerText =
    `${totalItems} Item${
      totalItems > 1 ? 's' : ''
    }`;

  floatingTotal.innerText =
    `RM ${totalPrice.toFixed(2)}`;
}


// =============================
// CATEGORY FILTER
// =============================

document
  .querySelectorAll('.category-btn')
  .forEach(btn => {

    btn.addEventListener('click', () => {

      const category =
        btn.dataset.category;

      // ACTIVE

      document
        .querySelectorAll('.category-btn')
        .forEach(b => {

          b.classList.remove('active');
        });

      btn.classList.add('active');

      // HIDE ALL

      document
        .querySelectorAll('.menu-section')
        .forEach(section => {

          section.style.display = 'none';
        });

      // SHOW TARGET

      if (category === 'all') {

        // SHOW ALL SECTIONS

        document
          .querySelectorAll('.menu-section')
          .forEach(section => {

            section.style.display = 'block';
          });

      } else {

        const activeSection =
          document.getElementById(category);

        if (activeSection) {

          activeSection.style.display = 'block';
        }
      }
    });
  });


// =============================
// INITIALIZE
// =============================

document.addEventListener(
  'DOMContentLoaded',
  () => {

    updateFloatingCart();

    loadEditingCartItem();

    // INITIALIZE ACTIVE CATEGORY

    document
      .querySelectorAll('.menu-section')
      .forEach(section => {

        section.style.display = 'none';
      });

    // FIND ACTIVE BUTTON

    const activeBtn =
      document.querySelector('.category-btn.active');

    if (activeBtn) {

      const activeCategory =
        activeBtn.dataset.category;

      if (activeCategory === 'all') {

        document
          .querySelectorAll('.menu-section')
          .forEach(section => {

            section.style.display = 'block';
          });

      } else {

        const activeSection =
          document.getElementById(activeCategory);

        if (activeSection) {

          activeSection.style.display = 'block';
        }
      }
    }
  }
);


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
/* ================================
   MENU SEARCH
================================ */

const searchInput = document.getElementById('menu-search');

const noResults = document.getElementById('no-results');

if (searchInput) {

  searchInput.addEventListener('input', function () {

    const searchValue = this.value.trim().toLowerCase();

    const drinkCards = document.querySelectorAll('.drink-card');

    let visibleCount = 0;

    drinkCards.forEach(card => {

      const drinkName = card
        .querySelector('.drink-name')
        .textContent
        .toLowerCase();

      const drinkCategory = card
        .querySelector('.drink-category')
        .textContent
        .toLowerCase();

      const isMatch =
        drinkName.includes(searchValue) ||
        drinkCategory.includes(searchValue);

      if (isMatch) {

        card.classList.remove('hidden');

        visibleCount++;

      } else {

        card.classList.add('hidden');
      }

    });

    /* SHOW / HIDE EMPTY MESSAGE */

    if (visibleCount === 0) {

      noResults.classList.add('show');

    } else {

      noResults.classList.remove('show');
    }

  });

}