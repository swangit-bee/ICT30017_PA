/* =========================================================
   CART STORAGE
========================================================= */

let cart =
  JSON.parse(localStorage.getItem('cart'))
  || [];


/* =========================================================
   MODAL STATE
========================================================= */

let modalHotPrice = 0;
let modalColdPrice = 0;
let modalBlendedPrice = 0;

let selectedTemp = 'hot';

let modalMilkPrice = 0;
let modalAddonPrice = 0;

let modalQty = 1;

let selectedMilk = 'Fresh Milk';

let selectedAddons = [];

let hasTemperatureOption = true;


/* =========================================================
   SEARCH
========================================================= */

const searchInput =
  document.getElementById('menu-search');

const drinkCards =
  document.querySelectorAll('.drink-card');

const menuSections =
  document.querySelectorAll('.menu-section');

const noResults =
  document.getElementById('no-results');

if (searchInput) {

  searchInput.addEventListener('input', () => {

    const keyword =
      searchInput.value
        .trim()
        .toLowerCase();

    let visibleCount = 0;

    drinkCards.forEach(card => {

      const drinkName =
        card.querySelector('.drink-name')
          ?.innerText
          .toLowerCase();

      const category =
        card.querySelector('.drink-category')
          ?.innerText
          .toLowerCase();

      const matched =
        drinkName.includes(keyword)
        ||
        category.includes(keyword);

      card.style.display =
        matched ? '' : 'none';

      if (matched) {

        visibleCount++;
      }
    });

    menuSections.forEach(section => {

      const visibleCards =
        section.querySelectorAll(
          '.drink-card:not([style*="display: none"])'
        );

      section.style.display =
        visibleCards.length > 0
          ? ''
          : 'none';
    });

    noResults.style.display =
      visibleCount === 0
        ? 'block'
        : 'none';
  });
}


/* =========================================================
   CATEGORY FILTER
========================================================= */

const categoryButtons =
  document.querySelectorAll('.category-btn');

categoryButtons.forEach(btn => {

  btn.addEventListener('click', () => {

    categoryButtons.forEach(b => {

      b.classList.remove('active');
    });

    btn.classList.add('active');

    const category =
      btn.dataset.category;

    if (category === 'all') {

      menuSections.forEach(section => {

        section.style.display = '';
      });

      return;
    }

    menuSections.forEach(section => {

      section.style.display =
        section.id === category
          ? ''
          : 'none';
    });

    const targetSection =
      document.getElementById(category);

    if (targetSection) {

      targetSection.scrollIntoView({

        behavior: 'smooth',

        block: 'start'
      });
    }
  });
});


/* =========================================================
   OPEN MODAL
========================================================= */

window.openDrinkModal = function(event) {

  const card =
    event.target.closest('.drink-card');

  if (!card) return;

  const btn =
    card.querySelector('.btn-icon');

  if (!btn) return;

  /* RESET */

  selectedTemp = 'cold';

  modalMilkPrice = 0;

  modalAddonPrice = 0;

  modalQty = 1;

  selectedMilk = 'Fresh Milk';

  selectedAddons = [];

  /* PRICES */

 modalHotPrice =
  parseFloat(btn.dataset.hot);

modalColdPrice =
  parseFloat(btn.dataset.cold);

modalBlendedPrice =
  parseFloat(btn.dataset.blended);

const hasMilkOption =
  btn.dataset.milk === 'true';

const optionalMilk =
  btn.dataset.optionalMilk === 'true';
  
  /* FALLBACKS */

if (
  isNaN(modalHotPrice)
  &&
  !isNaN(modalColdPrice)
) {

  modalHotPrice =
    modalColdPrice;
}

if (
  isNaN(modalColdPrice)
  &&
  !isNaN(modalHotPrice)
) {

  modalColdPrice =
    modalHotPrice;
}

/* FIXED PRICE DRINKS */

if (!isNaN(fixedPrice)) {

  modalColdPrice = fixedPrice;

  selectedTemp = 'cold';
}

/* SINGLE BLENDED DRINKS */

if (
  isNaN(modalHotPrice)
  &&
  isNaN(modalColdPrice)
  &&
  !isNaN(modalBlendedPrice)
) {

  selectedTemp = 'blended';
}

/* TEMPERATURE */

hasTemperatureOption =
  (
    !isNaN(modalHotPrice)
    && !isNaN(modalColdPrice)
  )
  ||
  (
    !isNaN(modalHotPrice)
    && !isNaN(modalBlendedPrice)
  )
  ||
  (
    !isNaN(modalColdPrice)
    && !isNaN(modalBlendedPrice)
  );

/* FIXED ICED DRINKS */

if (!isNaN(fixedPrice)) {

  modalColdPrice =
    fixedPrice;

  selectedTemp = 'cold';

  hasTemperatureOption = false;
}

/* SINGLE BLENDED DRINKS */

if (
  isNaN(modalHotPrice)
  &&
  isNaN(modalColdPrice)
  &&
  !isNaN(modalBlendedPrice)
) {

  selectedTemp = 'blended';

  hasTemperatureOption = false;
}

/* HIDE TEMP FOR FIXED DRINKS */

if (!isNaN(fixedPrice)) {

  hasTemperatureOption = false;
}

  const tempSection =
    document.getElementById(
      'modal-temp-section'
    );

  const hotBtn =
    document.getElementById(
      'temp-hot'
    );

  const coldBtn =
    document.getElementById(
      'temp-cold'
    );

  const blendedBtn =
    document.getElementById(
      'temp-blended'
    );

  if (hasTemperatureOption) {

    tempSection.style.display = '';

    [hotBtn, coldBtn, blendedBtn]
      .forEach(btn => {

        btn.classList.remove('active');
      });

    hotBtn.style.display =
      !isNaN(modalHotPrice)
        ? 'flex'
        : 'none';

    coldBtn.style.display =
      !isNaN(modalColdPrice)
        ? 'flex'
        : 'none';

    blendedBtn.style.display =
      !isNaN(modalBlendedPrice)
        ? 'flex'
        : 'none';

    if (!isNaN(modalHotPrice)) {

      selectedTemp = '';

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

  /* MILK SECTION */

const milkSections =
  document.querySelectorAll(
    '.option-section'
  );

const milkSection =
  [...milkSections].find(section =>
    section.querySelector('.option-label')
      ?.innerText
      .includes('MILK')
  );

if (milkSection) {

  milkSection.style.display =
    (
      hasMilkOption
      || optionalMilk
    )
      ? ''
      : 'none';
}

  /* CONTENT */

  const drinkName =
    card.querySelector('.drink-name')
      ?.innerText || '';

  const cardImg =
    card.querySelector('img');

  const modalImg =
    document.getElementById(
      'modal-image'
    );

  if (cardImg && modalImg) {

    modalImg.src =
      cardImg.src;

    modalImg.alt =
      drinkName;
  }

  document.getElementById(
    'modal-drink-name'
  ).innerText =
    drinkName;

  document.getElementById(
    'modal-qty'
  ).innerText =
    modalQty;

  /* RESET MILK BUTTONS */

document
  .querySelectorAll(
    '.option-section .option-btn'
  )
  .forEach(btn => {

    if (
      btn.classList.contains(
        'toggle-btn'
      )
    ) return;

    btn.classList.remove('active');
  });

/* NORMAL MILK DRINKS */

if (hasMilkOption) {

  selectedMilk =
    'Fresh Milk';

  modalMilkPrice = 0;

  const freshMilkBtn =
    [...document.querySelectorAll(
      '.option-section .option-btn'
    )].find(btn =>
      btn.innerText.includes(
        'Fresh Milk'
      )
    );

  if (freshMilkBtn) {

    freshMilkBtn.classList.add(
      'active'
    );
  }

/* OPTIONAL MILK
   (SMOOTHIES) */

} else if (optionalMilk) {

  selectedMilk = '';

  modalMilkPrice = 0;

/* NO MILK DRINKS */

} else {

  selectedMilk = '';

  modalMilkPrice = 0;
}

  /* RESET ADDONS */

  document
    .querySelectorAll('.toggle-btn')
    .forEach(btn => {

      btn.classList.remove('active');
    });

  /* RESET NOTES */

  const notesInput =
    document.querySelector(
      '.special-instructions'
    );

  if (notesInput) {

    notesInput.value = '';
  }

  updateModalPrice();

  document
    .getElementById('drink-modal')
    .classList.add('show');
};


/* =========================================================
   CLOSE MODAL
========================================================= */

window.closeDrinkModal = function() {

  document
    .getElementById('drink-modal')
    .classList.remove('show');
};


/* =========================================================
   TEMPERATURE
========================================================= */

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


/* =========================================================
   MILK
========================================================= */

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

  selectedMilk =
    btn.innerText.trim();

  modalMilkPrice =
    extraPrice || 0;

  updateModalPrice();
};


/* =========================================================
   ADDONS
========================================================= */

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


/* =========================================================
   QUANTITY
========================================================= */

window.changeModalQty = function(change) {

  modalQty =
    Math.max(
      1,
      modalQty + change
    );

  document.getElementById(
    'modal-qty'
  ).innerText =
    modalQty;

  updateModalPrice();
};


/* =========================================================
   PRICE
========================================================= */

function updateModalPrice() {

  let base = 0;

  if (selectedTemp === 'hot') {

    base = modalHotPrice;

  } else if (selectedTemp === 'cold') {

    base = modalColdPrice;

  } else {

    base =
      modalBlendedPrice
      || modalColdPrice;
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


/* =========================================================
   FLOATING CART
========================================================= */

function updateFloatingCart() {

  const floatingBtn =
    document.getElementById(
      'floating-cart-btn'
    );

  const countText =
    document.getElementById(
      'floating-cart-count'
    );

  const totalText =
    document.getElementById(
      'floating-cart-total'
    );

  if (
    !floatingBtn
    ||
    !countText
    ||
    !totalText
  ) return;

  if (cart.length === 0) {

    floatingBtn.classList.remove('show');

    return;
  }

  let totalItems = 0;

  let totalPrice = 0;

  cart.forEach(item => {

    totalItems += item.quantity;

    totalPrice +=
      item.price * item.quantity;
  });

  countText.innerText =
    `${totalItems} Items`;

  totalText.innerText =
    `RM ${totalPrice.toFixed(2)}`;

  floatingBtn.classList.add('show');
}


/* =========================================================
   ADD TO CART
========================================================= */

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

  if (selectedTemp === 'hot') {

    basePrice = modalHotPrice;

  } else if (selectedTemp === 'cold') {

    basePrice = modalColdPrice;

  } else {

    basePrice =
      modalBlendedPrice
      || modalColdPrice;
  }

  const finalPrice =
    (
      basePrice
      +
      modalMilkPrice
      +
      modalAddonPrice
    );

  const notesInput =
    document.querySelector(
      '.special-instructions'
    );

  const notes =
    notesInput
      ? notesInput.value
      : '';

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
    : '',

    milk: selectedMilk,

    addons: [...selectedAddons],

    notes: notes,

    price: Number(
      finalPrice.toFixed(2)
    )
  };

  /* EDIT EXISTING ITEM */

  const editingData =
    localStorage.getItem(
      'editingCartItem'
    );

  if (editingData) {

    const parsed =
      JSON.parse(editingData);

    cart[parsed.index] =
      cartItem;

    localStorage.removeItem(
      'editingCartItem'
    );

  } else {

    cart.push(cartItem);
  }

  localStorage.setItem(
    'cart',
    JSON.stringify(cart)
  );

  updateFloatingCart();

  closeDrinkModal();

  /* TOAST */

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

  /* RETURN TO CART AFTER EDIT */

  if (editingData) {

    setTimeout(() => {

      window.location.href =
        'cart.html';

    }, 500);
  }
};


/* =========================================================
   LIGHTBOX
========================================================= */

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
  ) return;

  lightboxImg.src =
    modalImg.src;

  lightboxImg.alt =
    modalImg.alt;

  lightbox.classList.add('show');
};


window.closeImageLightbox = function() {

  const lightbox =
    document.getElementById(
      'image-lightbox'
    );

  if (lightbox) {

    lightbox.classList.remove('show');
  }
};


/* =========================================================
   LOAD EDIT ITEM
========================================================= */

function loadEditingCartItem() {

  const editingData =
    localStorage.getItem(
      'editingCartItem'
    );

  if (!editingData) return;

  const parsed =
    JSON.parse(editingData);
    /* ONLY OPEN FROM EDIT */

if (!parsed.fromEdit) {

  localStorage.removeItem(
    'editingCartItem'
  );

  return;
}

  const item =
    parsed.item;

  const cards =
    document.querySelectorAll(
      '.drink-card'
    );

  let matchedCard = null;

  cards.forEach(card => {

    const name =
      card.querySelector(
        '.drink-name'
      )?.innerText.trim();

    if (name === item.name) {

      matchedCard = card;
    }
  });

  if (!matchedCard) return;

  setTimeout(() => {

    openDrinkModal({
      target: matchedCard
    });

    /* RESTORE TEMP */

if (item.temperature) {

  const restoredTemp =
    item.temperature
      .trim()
      .toLowerCase();

  selectedTemp =
    restoredTemp;

  setTimeout(() => {

    const hotBtn =
      document.getElementById(
        'temp-hot'
      );

    const coldBtn =
      document.getElementById(
        'temp-cold'
      );

    const blendedBtn =
      document.getElementById(
        'temp-blended'
      );

    [hotBtn, coldBtn, blendedBtn]
      .forEach(btn => {

        if (!btn) return;

        btn.classList.remove(
          'active'
        );
      });

    if (
      restoredTemp === 'hot'
      &&
      hotBtn
    ) {

      hotBtn.classList.add(
        'active'
      );

    } else if (
      restoredTemp === 'cold'
      &&
      coldBtn
    ) {

      coldBtn.classList.add(
        'active'
      );

    } else if (
      restoredTemp === 'blended'
      &&
      blendedBtn
    ) {

      blendedBtn.classList.add(
        'active'
      );
    }

    updateModalPrice();

  }, 150);
}

    /* RESTORE MILK */

    selectedMilk =
      item.milk || 'Fresh Milk';

    modalMilkPrice = 0;

    document
      .querySelectorAll(
        '.option-section .option-btn'
      )
      .forEach(btn => {

        if (
          btn.classList.contains(
            'toggle-btn'
          )
        ) return;

        btn.classList.remove('active');

        if (
          btn.innerText.trim()
          === selectedMilk
        ) {

          btn.classList.add('active');

          const match =
            btn.innerText.match(
              /\+RM\s([\d.]+)/
            );

          modalMilkPrice =
            match
              ? parseFloat(match[1])
              : 0;
        }
      });

    /* RESTORE ADDONS */

    selectedAddons =
      item.addons || [];

    modalAddonPrice = 0;

    document
      .querySelectorAll('.toggle-btn')
      .forEach(btn => {

        btn.classList.remove('active');

        const addonText =
          btn.innerText
            .split('(+')[0]
            .trim();

        if (
          selectedAddons.includes(
            addonText
          )
        ) {

          btn.classList.add('active');

          const match =
            btn.innerText.match(
              /\+RM\s([\d.]+)/
            );

          modalAddonPrice +=
            match
              ? parseFloat(match[1])
              : 0;
        }
      });

    /* RESTORE NOTES */

    const notesInput =
      document.querySelector(
        '.special-instructions'
      );

    if (notesInput) {

      notesInput.value =
        item.notes || '';
    }

   /* RESTORE QUANTITY */

modalQty =
  item.quantity || 1;

document.getElementById(
  'modal-qty'
).innerText =
  modalQty;

updateModalPrice();

/* CLEAR EDIT FLAG */

parsed.fromEdit = false;

localStorage.setItem(
  'editingCartItem',
  JSON.stringify(parsed)
);

  }, 400);
}


/* =========================================================
   BUTTON ALIASES
========================================================= */

window.decreaseQty = function() {

  changeModalQty(-1);
};

window.increaseQty = function() {

  changeModalQty(1);
};

window.addToCart = function() {

  confirmAddToCart();
};


/* =========================================================
   INIT
========================================================= */

updateFloatingCart();

loadEditingCartItem();