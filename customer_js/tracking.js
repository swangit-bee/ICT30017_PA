// ========== GLOBAL VARIABLES ==========
let selectedRating = 0;
let supabaseClient = null;
let currentStep = 1;
let currentOrderId = null;
let currentTrackingToken = null;
let currentEstimatedMinutes = 5;
let currentEstimatedReadyAt = null;
let remainingSeconds = 0;

let countdownStartedMinutes = null;
let countdownStartedAt = null;
let countdownDeadlineMs = null;
let countdownStatus = null;

let statusSubscription = null;
let progressInterval = null;
let pollingInterval = null;
let countdownInterval = null;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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

async function openToyyibPay(kind, orderKey, token) {
  const returnPage = new URL(kind === 'normal' ? 'tracking.html' : 'bulk-status.html', window.location.href);
  returnPage.search = '';
  returnPage.hash = '';
  const result = await fetch(SUPABASE_URL + '/functions/v1/create-toyyibpay-bill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify({ kind, order_key: String(orderKey), tracking_token: token, return_page: returnPage.href })
  });
  const data = await result.json();
  if (!result.ok || !data.payment_url) throw new Error(data.error || 'Unable to open payment.');
  const target = new URL(data.payment_url);
  if (target.origin !== 'https://dev.toyyibpay.com') throw new Error('Invalid payment URL.');
  window.location.assign(target.href);
}

function mapStatusToStep(status) {
  const statusMap = {
    queued: 1,
    preparing: 2,
    ready: 3,
    completed: 4,
    cancelled: 0
  };

  return statusMap[status] || 1;
}

function formatCurrency(value) {
  return `RM ${Number(value || 0).toFixed(2)}`;
}

function formatPickupDateTime(value) {
  const pickupDate = new Date(value);
  if (Number.isNaN(pickupDate.getTime())) return 'Pickup time unavailable';

  return new Intl.DateTimeFormat('en-MY', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kuching'
  }).format(pickupDate);
}

function formatEstimatedMessage(minutes) {
  const safeMinutes = Math.max(0, Number(minutes) || 0);
  if (safeMinutes === 0) return 'Your order should be ready now';
  return `Estimated ready in ${safeMinutes} minute${safeMinutes === 1 ? '' : 's'}`;
}

function getDefaultEstimatedMinutes(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const itemCount = items.reduce((total, item) => total + Number(item?.quantity || 1), 0);
  return Math.max(5, itemCount * 5 || 5);
}

function getEstimatedMinutesFromOrder(order) {
  const estimatedMinutes = Number.parseInt(
    order?.estimated_minutes,
    10
  );

  if (
    Number.isInteger(estimatedMinutes) &&
    estimatedMinutes >= 0 &&
    estimatedMinutes <= 240
  ) {
    return estimatedMinutes;
  }

  return getDefaultEstimatedMinutes(order);
}

// ========== PREPARATION COUNTDOWN ==========

function stopPreparationCountdown() {

  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
}

function startPreparationCountdown(minutes, estimatedReadyAt = null) {
  stopPreparationCountdown();

  const timestamp = estimatedReadyAt
    ? new Date(estimatedReadyAt).getTime()
    : NaN;

  // Prefer the database's absolute ready time. This keeps polling from
  // restarting the customer's countdown at the original minute value.
  countdownDeadlineMs = Number.isFinite(timestamp)
    ? timestamp
    : Date.now() + Math.max(0, Number(minutes) || 0) * 60 * 1000;

  const tick = () => {
    remainingSeconds = Math.max(
      0,
      Math.ceil((countdownDeadlineMs - Date.now()) / 1000)
    );

    updateCountdownDisplay();

    if (remainingSeconds <= 0) {
      stopPreparationCountdown();
    }
  };

  tick();

  if (remainingSeconds > 0) {
    countdownInterval = setInterval(tick, 1000);
  }
}

function updateCountdownDisplay() {

  const estimatedTime =
    document.getElementById('estimatedTime');

  const pickupStatusDescription =
    document.getElementById('pickupStatusDescription');

  const minutes =
    Math.floor(remainingSeconds / 60);

  const seconds =
    remainingSeconds % 60;

  const countdownText =
    `Estimated ready in ${minutes}:${String(seconds).padStart(2, '0')}`;

  if (estimatedTime) {
    estimatedTime.innerText = countdownText;
  }

  if (pickupStatusDescription) {
    pickupStatusDescription.innerText = countdownText;
  }
}

// Show fulfilment information only after the tracking RPC confirms payment.
function hasVerifiedPayment(order) {
  return order?.payment_details?.status === 'paid';
}

function updatePaymentTrackingVisibility(order) {
  const paid = hasVerifiedPayment(order);
  const showPickup = paid && order.status !== 'cancelled';
  for (const selector of ['.tracking-hero-image', '.pickup-number-box', '.tracking-card']) {
    const element = document.querySelector(selector);
    if (element) element.style.display = showPickup ? '' : 'none';
  }
  const confirmation = document.querySelector('.email-status-section');
  if (confirmation) confirmation.style.display = paid ? '' : 'none';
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

  // A cancelled order is a terminal state, not the Completed progress step.
  if (String(order?.status || '').toLowerCase() === 'cancelled') {
    stopPreparationCountdown();
    steps.forEach(step => step?.classList.remove('active', 'completed'));
    if (progressBar) progressBar.style.width = '0%';
    if (statusIcon) statusIcon.className = 'ph ph-x-circle';
    if (statusMessage) statusMessage.textContent = 'Your order has been cancelled.';
    if (statusCard) statusCard.classList.remove('ready-status');
    if (estimatedTimeContainer) estimatedTimeContainer.style.display = 'none';
    if (pickupStatusTitle) pickupStatusTitle.textContent = 'Order Cancelled';
    const paymentRetry = document.getElementById('retryToyyibPay');
    if (paymentRetry) paymentRetry.style.display = 'none';
    if (pickupStatusDescription) {
      pickupStatusDescription.textContent = 'This order has been cancelled. If you need help, please contact M Coffee.';
    }
    return;
  }

  // A returned browser status is not payment proof. Use the RPC's real status.
  const paymentStatus = String(order?.payment_details?.status || '');
  let retry = document.getElementById('retryToyyibPay');
  if (retry) retry.style.display = 'none';
  if (order && paymentStatus !== 'paid') {
    stopPreparationCountdown();
    steps.forEach(step => step?.classList.remove('active', 'completed'));
    if (progressBar) progressBar.style.width = '0%';
    if (statusIcon) statusIcon.className = paymentStatus === 'failed' ? 'ph ph-x-circle' : 'ph ph-hourglass-high';
    if (statusCard) statusCard.classList.remove('ready-status');
    if (estimatedTimeContainer) estimatedTimeContainer.style.display = 'none';
    const label = paymentStatus === 'failed' ? 'Payment failed' : paymentStatus === 'pending' ? 'Awaiting payment verification' : 'Payment not confirmed';
    if (statusMessage) statusMessage.textContent = label;
    if (pickupStatusTitle) pickupStatusTitle.textContent = label;
    if (pickupStatusDescription) pickupStatusDescription.textContent = paymentStatus === 'failed'
      ? 'Your payment was unsuccessful. Your order will enter the kitchen only after payment is verified. ToyyibPay may require you to wait 10 minutes before trying again.'
      : 'Your order will enter the kitchen only after payment is verified.';
    const retryContainer = document.querySelector('.pickup-hero-card');
    if (['pending', 'failed'].includes(paymentStatus) && order.status === 'queued' && retryContainer) {
      if (!retry) {
        retry = document.createElement('button');
        retry.id = 'retryToyyibPay';
        retry.type = 'button';
        retry.className = 'btn btn-primary btn-full';
        retry.addEventListener('click', async () => {
          retry.disabled = true;
          try { await openToyyibPay('normal', currentOrderId, currentTrackingToken); }
          catch (err) { alert(err.message || 'Unable to open payment.'); retry.disabled = false; }
        });
        retryContainer.appendChild(retry);
      }
      retry.textContent = paymentStatus === 'failed' ? 'Retry Payment' : 'Continue to Payment';
      retry.style.display = '';
    }
    return;
  }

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

  stopPreparationCountdown();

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

  const scheduledPickupTime = String(order?.pickup_mode || 'asap').toLowerCase() === 'schedule'
    ? order?.pickup_time
    : null;

  if (scheduledPickupTime) {
    if (estimatedTimeContainer) estimatedTimeContainer.style.display = 'none';
    if (pickupStatusDescription) {
      pickupStatusDescription.innerText = `Scheduled pickup: ${formatPickupDateTime(scheduledPickupTime)}`;
    }
  } else {
    if (estimatedTimeContainer) estimatedTimeContainer.style.display = 'flex';
    if (estimatedTime) {
      estimatedTime.innerText = `Estimated ready in ${estimatedMinutes} mins`;
    }
    if (pickupStatusDescription) {
      pickupStatusDescription.innerText = `Estimated ready in ${estimatedMinutes} mins`;
    }
  }

  if (pickupStatusTitle) {
    pickupStatusTitle.innerText = 'Your order is in queue';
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

  const orderReadyAt = order?.estimated_ready_at || currentEstimatedReadyAt || null;

  if (
    countdownStatus !== 'preparing' ||
    countdownStartedMinutes !== estimatedMinutes ||
    countdownStartedAt !== orderReadyAt
  ) {
    countdownStatus = 'preparing';
    countdownStartedMinutes = estimatedMinutes;
    countdownStartedAt = orderReadyAt;
    startPreparationCountdown(estimatedMinutes, orderReadyAt);
  }

  if (pickupStatusTitle) {
    pickupStatusTitle.innerText =
      'Your order is being prepared by our barista';
  }

  // DO NOT manually set pickupStatusDescription here.
  // updateCountdownDisplay() handles it.
  updateCountdownDisplay();
}

  // ========= READY =========
else if (currentStep === 3) {

  stopPreparationCountdown();

  countdownStatus = 'ready';
  countdownStartedMinutes = null;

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

}

// ========= COMPLETED =========
else if (currentStep === 4) {

  stopPreparationCountdown();

  countdownStatus = 'completed';
  countdownStartedMinutes = null;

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
  const trackingEmailText = document.getElementById('trackingEmailText');
  const orderTimeElement = document.getElementById('orderTime');
  const queueNumberHero =
  document.getElementById('queueNumberHero');


  if (orderIdElement) {
    orderIdElement.innerText = order.order_number || order.id;
  }

  const pickupNumber = hasVerifiedPayment(order) && order.status !== 'cancelled' && order.queue_number
    ? `#${String(order.queue_number).padStart(3, '0')}`
    : '';
  if (queueNumberElement) queueNumberElement.innerText = pickupNumber;
  if (queueNumberHero) queueNumberHero.innerText = pickupNumber;

  if (customerEmailElement) {
    customerEmailElement.innerText = order.customer_email || '-';
  }

  if (trackingEmailText) {
    trackingEmailText.textContent = order.customer_email || 'Email address unavailable';
  }

  if (orderTimeElement && order.created_at) {
    orderTimeElement.innerText = new Date(order.created_at).toLocaleString();
  }

  // Read persisted pickup details from the secured tracking RPC response.
  const pickupModeElement = document.getElementById('pickupMode');
  const pickupTimeRow = document.getElementById('pickupTimeRow');
  const pickupTimeElement = document.getElementById('pickupTime');
  const isScheduledPickup = String(order.pickup_mode || 'asap').toLowerCase() === 'schedule';

  if (pickupModeElement) {
    pickupModeElement.textContent = isScheduledPickup ? 'Scheduled Pickup' : 'Ready Now';
  }

  if (pickupTimeRow && pickupTimeElement) {
    if (isScheduledPickup && order.pickup_time) {
      pickupTimeElement.textContent = formatPickupDateTime(order.pickup_time);
      pickupTimeRow.style.display = '';
    } else {
      pickupTimeElement.textContent = 'Not applicable';
      pickupTimeRow.style.display = 'none';
    }
  }

  const receiptItems = document.getElementById('receiptItems');

  if (receiptItems && Array.isArray(order.items)) {
    receiptItems.innerHTML = order.items.map(item => {
      const options = item.options || {};
      const tags = [];

      if (options.temperature) tags.push(options.temperature);
      if (options.milk) tags.push(options.milk);

      const milkLabel = String(options.milk || '').trim().toLowerCase();
      const displayAddons = Array.isArray(options.addons)
        ? options.addons.filter(addon => {
            const name = String(addon || '').trim().toLowerCase();
            return name && !name.includes('milk') && name !== milkLabel;
          })
        : [];

      if (displayAddons.length) tags.push(displayAddons.join(', '));
      if (options.notes) tags.push(options.notes);

      return `
        <div class="receipt-item">
          <div class="item-details">
            <span class="item-name">${escapeHtml(item.name || '')}</span>
            <span class="item-customization">${escapeHtml(tags.join(' • ') || 'No customization')}</span>
          </div>
          <div class="item-quantity">x${escapeHtml(item.quantity || 1)}</div>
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

  const paymentMethodLabel = document.querySelector('.payment-method span');
  if (paymentMethodLabel) {
    const method = String(order.payment_method || '').toLowerCase();
    const paymentDetails = order.payment_details || {};

    if (paymentDetails.status !== 'paid') {
      paymentMethodLabel.textContent = paymentDetails.status === 'failed' ? 'Payment failed' : 'Payment not confirmed';
    } else if (method === 'fpx') {
      paymentMethodLabel.textContent = paymentDetails.bank
        ? `Paid with ${paymentDetails.bank} (FPX)`
        : 'Paid with FPX';
    } else if (method === 'ewallet') {
      paymentMethodLabel.textContent = paymentDetails.ewallet
        ? `Paid with ${paymentDetails.ewallet} (E-Wallet)`
        : 'Paid with E-Wallet';
    } else {
      paymentMethodLabel.textContent = method
        ? `Payment method: ${method.toUpperCase()}`
        : 'Payment method unavailable';
    }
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
  updatePaymentTrackingVisibility(order);
  if (hasVerifiedPayment(order) && order.status !== 'cancelled') updateTrackingBanner(order.status);

  currentEstimatedMinutes = getEstimatedMinutesFromOrder(order);
  currentEstimatedReadyAt = order.estimated_ready_at || null;
  currentStep = mapStatusToStep(order.status);
  updateOrderStatus(order);
  renderOrderSummary(order);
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
function showTrackingError(message) {
  updatePaymentTrackingVisibility(null);
  const retry = document.getElementById('retryToyyibPay');
  if (retry) retry.style.display = 'none';
  stopPreparationCountdown();

  if (pollingInterval) {
    clearInterval(pollingInterval);
    pollingInterval = null;
  }

  const title = document.getElementById('pickupStatusTitle');
  const description = document.getElementById('pickupStatusDescription');
  const statusMessage = document.getElementById('statusMessage');
  const estimatedContainer = document.getElementById('estimatedTimeContainer');
  const progressBar = document.getElementById('progressBar');

  if (title) title.textContent = 'Unable to load your order';
  if (description) description.textContent = message || 'Please check your tracking link or contact M Coffee.';
  if (statusMessage) statusMessage.textContent = 'Order information is currently unavailable.';
  if (estimatedContainer) estimatedContainer.style.display = 'none';
  if (progressBar) progressBar.style.width = '0%';
}

async function loadOrderData() {
  const { orderId, token } = getTrackingContextFromURL();

  if (!orderId || !token) {
    showTrackingError('This tracking link is incomplete. Please open the tracking link provided after checkout.');
    return;
  }

  currentOrderId = orderId;
  currentTrackingToken = token;

  if (!supabaseClient) {
    showTrackingError('The order tracking service is unavailable. Please refresh the page or contact M Coffee.');
    return;
  }

  try {
    const order = await fetchOrderByRpc();

    if (!order) {
      throw new Error('Order not found for the supplied tracking details.');
    }

    if (!order.payment_details) {
      order.payment_details = {};
    }

    applyOrderData(order);
    subscribeToOrderStatus();
    startStatusPolling();
  } catch (error) {
    console.error('Error loading order:', error);
    showTrackingError('We could not find this order. Please check your tracking link or contact M Coffee.');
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