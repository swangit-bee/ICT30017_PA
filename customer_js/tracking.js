// ========== GLOBAL VARIABLES ==========
let selectedRating = 0;
let supabaseClient = null;
let currentStep = 1;
let currentOrderId = null;
let currentTrackingToken = null;
let currentEstimatedMinutes = 5;
let statusSubscription = null;
let progressInterval = null;
let pollingInterval = null;
let currentOrderData = null;

/* =========================================================
   CONFIRMATION BANNER — populate from sessionStorage (demo)
========================================================= */

function populateConfirmationBanner() {

  const numEl   = document.getElementById('confirm-order-num');
  const pickEl  = document.getElementById('confirm-pickup-label');
  const noteEl  = document.getElementById('confirm-pickup-note');
  const bannerEl = document.getElementById('confirm-banner');

  if (!bannerEl) return;

  const orderNumber =
    sessionStorage.getItem('last_order_number') || '';

  const pickupMode =
    sessionStorage.getItem('checkout_pickup_mode') || 'asap';

  const pickupDate =
    sessionStorage.getItem('checkout_pickup_date') || '';

  const pickupTime =
    sessionStorage.getItem('checkout_pickup_time') || '';

  /* If no order number in session, hide banner (direct visit) */

  if (!orderNumber) {
    bannerEl.style.display = 'none';
    return;
  }

  /* Set order number */

  if (numEl) numEl.textContent = orderNumber;

  /* Pickup label */

  if (pickEl) {
    pickEl.textContent =
      pickupMode === 'schedule' ? 'Scheduled Pickup' : 'Ready Now';
  }

  /* Pickup note */

  if (noteEl) {

    if (pickupMode === 'schedule' && pickupDate && pickupTime) {

      const d = new Date(`${pickupDate}T${pickupTime}`);

      noteEl.textContent = `Scheduled for ${d.toLocaleString('en-MY', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })}`;

    } else {

      noteEl.textContent = 'Estimated preparation: 5–10 minutes';
    }
  }

  /* Also try to fill existing #orderId and #queueNumberHero if present */

  const trackingOrderId = document.getElementById('orderId');

  if (trackingOrderId && orderNumber) {
    trackingOrderId.textContent = orderNumber;
  }

  const queueNumber = sessionStorage.getItem('last_queue_number');

  const heroQueue = document.getElementById('queueNumberHero');

  if (heroQueue && queueNumber) {
    heroQueue.textContent = `#${String(queueNumber).padStart(3, '0')}`;
  }

  const smallQueue = document.getElementById('queueNumber');

  if (smallQueue && queueNumber) {
    smallQueue.textContent = `#${String(queueNumber).padStart(3, '0')}`;
  }

  /* Clear cart now that order is placed */

  localStorage.removeItem('cart');
}

/* Run the banner population first thing */

document.addEventListener('DOMContentLoaded', populateConfirmationBanner);

// ========== CLIENT INITIALIZATION ==========
function initializeSupabaseClient() {
  if (supabaseClient) {
    return supabaseClient;
  }

  if (
    typeof window.supabase === 'undefined'
    ||
    typeof SUPABASE_URL === 'undefined'
    ||
    typeof SUPABASE_ANON_KEY === 'undefined'
  ) {
    return null;
  }

  if (typeof window.supabase.createClient === 'function') {
    supabaseClient = window.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY
    );
  } else {
    supabaseClient = window.supabaseClient || null;
  }

  if (supabaseClient) {
    window.supabaseClient = supabaseClient;
  }

  return supabaseClient;
}

// ========== GET CONTEXT FROM URL ==========
function getTrackingContextFromURL() {
  const urlParams = new URLSearchParams(window.location.search);

  return {
    orderId: urlParams.get('orderId'),
    token: urlParams.get('token')
  };
}

function mapStatusToStep(status) {
  const statusMap = {
    queued: 1,
    preparing: 2,
    ready: 3,
    completed: 4,
    cancelled: 4
  };

  return statusMap[status] || 1;
}

function formatCurrency(value) {
  return `RM ${Number(value || 0).toFixed(2)}`;
}

function formatEstimatedMessage(minutes) {
  const safeMinutes = Math.max(5, Number(minutes) || 5);
  return `Estimated ready in ${safeMinutes} minute${safeMinutes === 1 ? '' : 's'}`;
}

function getDefaultEstimatedMinutes(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const itemCount = items.reduce((total, item) => total + Number(item?.quantity || 1), 0);
  return Math.max(5, itemCount * 5 || 5);
}

function getEstimatedMinutesFromOrder(order) {
  const paymentDetails = order?.payment_details || {};
  const estimatedFromPayment = Number.parseInt(paymentDetails.estimated_minutes, 10);

  if (Number.isFinite(estimatedFromPayment) && estimatedFromPayment >= 5) {
    return estimatedFromPayment;
  }

  return getDefaultEstimatedMinutes(order);
}

// ========== UPDATE ORDER STATUS UI ==========
function updateOrderStatus(order = null) {

  const stepQueued = document.getElementById('stepQueued');
  const stepPreparing = document.getElementById('stepPreparing');
  const stepReady = document.getElementById('stepReady');
  const stepCompleted = document.getElementById('stepCompleted');

  const progressBar = document.getElementById('progressBar');

  const statusIcon =
    document.getElementById('statusIconElement');

  const statusMessage =
    document.getElementById('statusMessage');

  const statusCard =
    document.getElementById('statusCard');

  const estimatedTimeContainer =
    document.getElementById('estimatedTimeContainer');

  const estimatedTime =
    document.getElementById('estimatedTime');

  const pickupStatusTitle =
    document.getElementById('pickupStatusTitle');

  const pickupStatusDescription =
    document.getElementById('pickupStatusDescription');

  const estimatedMinutes = order
    ? getEstimatedMinutesFromOrder(order)
    : Math.max(5, Number(currentEstimatedMinutes) || 5);

  currentEstimatedMinutes = estimatedMinutes;

  const steps = [
    stepQueued,
    stepPreparing,
    stepReady,
    stepCompleted
  ];

  const progressPercent = [33, 66, 85, 100];

  steps.forEach((step, index) => {

    if (!step) return;

    if (index + 1 < currentStep) {

      step.classList.add('completed');
      step.classList.remove('active');

    } else if (index + 1 === currentStep) {

      step.classList.add('active');
      step.classList.remove('completed');

    } else {

      step.classList.remove('active', 'completed');

    }

  });

  if (progressBar) {
    progressBar.style.width =
      progressPercent[currentStep - 1] + '%';
  }

  // ========= QUEUED =========
if (currentStep === 1) {

  if (statusIcon) {
    statusIcon.className = 'ph ph-hourglass-high';
  }

  if (statusMessage) {
    statusMessage.innerText =
      'Your order is in queue';
  }

  if (statusCard) {
    statusCard.classList.remove('ready-status');
  }

  if (estimatedTimeContainer) {
    estimatedTimeContainer.style.display = 'flex';
  }

  if (estimatedTime) {
    estimatedTime.innerText =
      formatEstimatedMessage(estimatedMinutes);
  }

  if (pickupStatusTitle) {
    pickupStatusTitle.innerText =
      'Your order is in queue';
  }

  if (pickupStatusDescription) {
    pickupStatusDescription.innerText =
      `Estimated pickup in ${estimatedMinutes} mins`;
  }

}

  // ========= PREPARING =========
  else if (currentStep === 2) {

    if (statusIcon) {
      statusIcon.className = 'ph ph-coffee';
    }

    if (statusMessage) {
      statusMessage.innerText =
        'Your order is being prepared by our barista';
    }

    if (statusCard) {
      statusCard.classList.remove('ready-status');
    }

    if (estimatedTimeContainer) {
      estimatedTimeContainer.style.display = 'flex';
    }

    if (estimatedTime) {
      estimatedTime.innerText =
        formatEstimatedMessage(estimatedMinutes);
    }

    if (pickupStatusTitle) {
  pickupStatusTitle.innerText =
    'Your order is being prepared by our barista';
}

if (pickupStatusDescription) {
  pickupStatusDescription.innerText =
    `Estimated pickup in ${estimatedMinutes} mins`;
}

  }

  // ========= READY =========
  else if (currentStep === 3) {

    if (statusIcon) {
      statusIcon.className = 'ph ph-check-circle';
    }

    if (statusMessage) {
      statusMessage.innerText =
        'Your order is ready for pickup!';
    }

    if (statusCard) {
      statusCard.classList.add('ready-status');
    }

    if (estimatedTimeContainer) {
      estimatedTimeContainer.style.display = 'none';
    }


    if (pickupStatusTitle) {
  pickupStatusTitle.innerText =
    'It is ready for pickup!';
}

if (pickupStatusDescription) {
  pickupStatusDescription.innerText =
    'Your order is ready for pickup!';
}

if (statusCard) {
  statusCard.classList.add('ready-status');
}

  }

  // ========= COMPLETED =========
  else if (currentStep === 4) {
    setTimeout(() => {

  showFeedbackModal();

}, 800);

    if (statusIcon) {
      statusIcon.className = 'ph ph-check-circle';
    }

    if (statusMessage) {
      statusMessage.innerText =
        'Order completed! Enjoy your drink!';
    }

    if (statusCard) {
      statusCard.classList.add('ready-status');
    }

    if (estimatedTimeContainer) {
      estimatedTimeContainer.style.display = 'none';
    }

    if (pickupStatusTitle) {
      pickupStatusTitle.innerText =
        'Order Completed';
    }

    if (pickupStatusDescription) {
  pickupStatusDescription.innerText =
    'Thank you for choosing M Coffee! We hope you enjoy your drink.';
}

  }

}

function renderOrderSummary(order) {
  currentOrderData = order;

  const orderIdElement = document.getElementById('orderId');
  const queueNumberElement = document.getElementById('queueNumber');
  const customerEmailElement = document.getElementById('customerEmail');
  const orderTimeElement = document.getElementById('orderTime');
  const queueNumberHero =
  document.getElementById('queueNumberHero');


  if (orderIdElement) {
    orderIdElement.innerText = order.order_number || order.id;
  }

  if (queueNumberElement) {

  queueNumberElement.innerText =
    order.queue_number
      ? `#${String(order.queue_number).padStart(3, '0')}`
      : '-';

}

if (queueNumberHero) {

  queueNumberHero.innerText =
    order.queue_number
      ? `#${String(order.queue_number).padStart(3, '0')}`
      : '#000';

}

  if (customerEmailElement) {
    customerEmailElement.innerText = order.customer_email || '-';
  }
  // EMAIL STATUS CARD
const trackingEmailText =
  document.getElementById(
    'trackingEmailText'
  );

if (
  trackingEmailText
) {

  trackingEmailText.innerText =
    order.customer_email
    || 'No email found';

}

  if (orderTimeElement && order.created_at) {
    orderTimeElement.innerText = new Date(order.created_at).toLocaleString();
  }

  const receiptItems = document.getElementById('receiptItems');

  if (receiptItems && Array.isArray(order.items)) {
    receiptItems.innerHTML = order.items.map(item => {
      const options = item.options || {};
      const tags = [];

      if (options.temperature) tags.push(options.temperature);
      if (options.milk) tags.push(options.milk);
      if (Array.isArray(options.addons) && options.addons.length) {
        tags.push(options.addons.join(', '));
      }
      if (options.notes) tags.push(options.notes);

      return `
        <div class="receipt-item">
          <div class="item-details">
            <span class="item-name">${item.name || ''}</span>
            <span class="item-customization">${tags.join(' • ') || 'No customization'}</span>
          </div>
          <div class="item-quantity">x${item.quantity || 1}</div>
          <div class="item-price">${formatCurrency(item.line_total)}</div>
        </div>
      `;
    }).join('');
  }

  const paymentRows = document.querySelectorAll('.payment-breakdown .payment-row');
  if (paymentRows.length >= 3) {
    paymentRows[0].innerHTML = `<span>Subtotal</span><span>${formatCurrency(order.subtotal)}</span>`;
    paymentRows[1].innerHTML = `<span>Tax</span><span>${formatCurrency(order.tax)}</span>`;
    paymentRows[2].innerHTML = `<span>Total</span><span>${formatCurrency(order.total)}</span>`;
  }
}

function updateTrackingBanner(status) {

  const banner =
    document.getElementById(
      'trackingHeroBanner'
    );

  if (!banner) return;

  const banners = {

    queued:
      'assets/images/tracking-queued.png',

    preparing:
      'assets/images/tracking-preparing.png',

    ready:
      'assets/images/tracking-ready.png',

    completed:
      'assets/images/tracking-completed.png'

  };

  banner.src =
    banners[status]
    || banners.queued;

}

function applyOrderData(order) {
  if (!order) return;
  updateTrackingBanner(order.status);

  currentEstimatedMinutes = getEstimatedMinutesFromOrder(order);
  currentStep = mapStatusToStep(order.status);
  updateOrderStatus(order);
  renderOrderSummary(order);
}

// ========== DEMO PROGRESS SIMULATION ==========
function startDemoProgress() {
  currentStep = 1;
  updateOrderStatus();
  
  if (progressInterval) clearInterval(progressInterval);
  
  let stepCounter = 1;
  progressInterval = setInterval(() => {
    if (stepCounter < 4) {
      stepCounter++;
      currentStep = stepCounter;
      updateOrderStatus();
    } else {
      clearInterval(progressInterval);
    }
  }, 6000);
}

async function fetchOrderByRpc() {
  if (!supabaseClient || !currentOrderId || !currentTrackingToken) {
    return null;
  }

  const { data, error } = await supabaseClient.rpc('get_order_for_tracking', {
    p_order_id: currentOrderId,
    p_tracking_token: currentTrackingToken
  });

  if (error) {
    throw error;
  }

  return Array.isArray(data) ? data[0] : data;
}

async function refreshTrackedOrder() {
  const order = await fetchOrderByRpc();
  applyOrderData(order);
  return order;
}

function startStatusPolling() {
  if (pollingInterval) {
    clearInterval(pollingInterval);
  }

  pollingInterval = setInterval(async () => {
    try {
      await refreshTrackedOrder();
    } catch (error) {
      console.error('Polling failed:', error.message || error);
    }
  }, 7000);
}

function subscribeToOrderStatus() {
  if (!supabaseClient || !currentOrderId) {
    return;
  }

  if (statusSubscription) {
    supabaseClient.removeChannel(statusSubscription);
  }

  statusSubscription = supabaseClient
    .channel(`tracking-order-${currentOrderId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `id=eq.${currentOrderId}`
      },
      async () => {
        try {
          await refreshTrackedOrder();
        } catch (error) {
          console.error('Realtime refresh failed:', error.message || error);
        }
      }
    )
    .subscribe(status => {
      if (status === 'CHANNEL_ERROR') {
        startStatusPolling();
      }
    });
}

// ========== LOAD ORDER DATA ==========
async function loadOrderData() {
  const { orderId, token } = getTrackingContextFromURL();

  if (!orderId || !token) {
    console.log('No order context found, using demo data');
    startDemoProgress();
    return;
  }

  currentOrderId = orderId;
  currentTrackingToken = token;

  if (!supabaseClient) {
    startDemoProgress();
    return;
  }

  try {
    const order = await fetchOrderByRpc();

    if (!order) {
      throw new Error('Order not found');
    }

    if (!order.payment_details) {
      order.payment_details = {};
    }

    applyOrderData(order);
    subscribeToOrderStatus();
    startStatusPolling();
  } catch (error) {
    console.error('Error loading order:', error);
    startDemoProgress();
  }
}


// ========== INITIALIZE PAGE ==========
document.addEventListener(
  'DOMContentLoaded',
  function () {

    console.log('Tracking page loaded');

    initializeSupabaseClient();

    loadOrderData();
    initializeFeedbackSystem();

  }
);
// ========================================
// FEEDBACK MODAL
// ========================================

function showFeedbackModal() {

  // CHECK IF CLOSED
  const dismissed =
    localStorage.getItem(
      `feedback_closed_${currentOrderId}`
    );

  // CHECK IF ALREADY SUBMITTED
  const submitted =
    localStorage.getItem(
      `feedback_${currentOrderId}`
    );

  // STOP POPUP
  if (dismissed || submitted) return;

  const modal =
    document.getElementById(
      'feedbackModal'
    );

  if (!modal) return;

  setTimeout(() => {

    modal.classList.add(
      'show'
    );

  }, 1000);

}

// ========================================
// FEEDBACK SYSTEM
// ========================================

function initializeFeedbackSystem() {

  const stars =
    document.querySelectorAll(
      '#feedbackStars .star'
    );

  // RESET ACTIVE STARS
  stars.forEach(star => {

    star.classList.remove(
      'active'
    );

  });

  // STAR CLICK
  stars.forEach(star => {

    star.addEventListener(
      'click',
      () => {

        selectedRating =
          Number(
            star.dataset.rating
          );

        // REMOVE ACTIVE
        stars.forEach(s => {

          s.classList.remove(
            'active'
          );

        });

        // ADD ACTIVE
        stars.forEach(s => {

          if (
            Number(s.dataset.rating)
            <= selectedRating
          ) {

            s.classList.add(
              'active'
            );

          }

        });

      }
    );

  });

  // SUBMIT BUTTON
  const submitBtn =
    document.getElementById(
      'submitFeedbackBtn'
    );

  // CLOSE BUTTON
  const closeBtn =
    document.getElementById(
      'feedbackCloseBtn'
    );

  // FLOAT BUTTON
  const floatBtn =
    document.getElementById(
      'feedbackFloatBtn'
    );

  // STOP IF BUTTON NOT FOUND
  if (!submitBtn) return;

  // CLOSE MODAL
  if (closeBtn) {

    closeBtn.addEventListener(
      'click',
      () => {

        const modal =
          document.getElementById(
            'feedbackModal'
          );

        if (modal) {

          modal.classList.remove(
            'show'
          );

        }

        // SAVE CLOSED STATE
        localStorage.setItem(
          `feedback_closed_${currentOrderId}`,
          'true'
        );

        // SHOW FLOAT BUTTON
        if (floatBtn) {

          floatBtn.style.display =
            'flex';

        }

      }
    );

  }

  // REOPEN MODAL
  if (floatBtn) {

    floatBtn.addEventListener(
      'click',
      () => {

        const modal =
          document.getElementById(
            'feedbackModal'
          );

        if (modal) {

          modal.classList.add(
            'show'
          );

        }

        // REMOVE CLOSED STATE
        localStorage.removeItem(
          `feedback_closed_${currentOrderId}`
        );

        // HIDE FLOAT BUTTON
        floatBtn.style.display =
          'none';

      }
    );

  }

  // SUBMIT FEEDBACK
  submitBtn.addEventListener(
    'click',
    () => {

      const comment =
        document.getElementById(
          'feedbackComment'
        ).value.trim();

      const feedbacks =
        JSON.parse(
          localStorage.getItem(
            'mcafe_feedbacks'
          )
        ) || [];

      // ADD FEEDBACK
      feedbacks.unshift({

        rating: selectedRating,

        comment:
          comment || 'Amazing drinks!',

        user:
          currentOrderData?.customer_email
            ?.split('@')[0]
            ?.charAt(0)
            .toUpperCase()
          +
          currentOrderData?.customer_email
            ?.split('@')[0]
            ?.slice(1)

          || 'M Coffee Customer',

        createdAt: Date.now()

      });

      // KEEP LATEST 5
      const latestFive =
        feedbacks.slice(0, 5);

      // SAVE
      localStorage.setItem(
        'mcafe_feedbacks',
        JSON.stringify(latestFive)
      );

      // MARK SUBMITTED
      localStorage.setItem(
        `feedback_${currentOrderId}`,
        'submitted'
      );

      // CLOSE MODAL
      const modal =
        document.getElementById(
          'feedbackModal'
        );

      if (modal) {

        modal.classList.remove(
          'show'
        );

      }

      // HIDE FLOAT BUTTON
      if (floatBtn) {

        floatBtn.style.display =
          'none';

      }

    }
  );

}

// ========================================
// INITIALIZE FEEDBACK
// ========================================

document.addEventListener(
  'DOMContentLoaded',
  () => {

    initializeFeedbackSystem();

  }
);