/* Customer bulk-order tracking.
   Status is retrieved only when the request reference and private tracking token match.
   Payment is confirmed only by the verified ToyyibPay callback. */

document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  const requestNumber = params.get('ref');
  const trackingToken = params.get('token');
  const refEl = document.getElementById('status-ref');
  const payButton = document.getElementById('status-pay-btn');

  if (refEl) refEl.textContent = requestNumber || 'Unknown';
  if (payButton) {
    payButton.hidden = true;
    payButton.style.display = 'none';
  }

  if (!requestNumber || !trackingToken || !window.bulkSupabaseClient) {
    showState('not-found');
    return;
  }

  let loading = false;
  let lastStatus = null;

  async function refreshStatus() {
    if (loading) return;
    loading = true;
    try {
      const { data, error } = await window.bulkSupabaseClient.rpc('get_bulk_order_status', {
        p_request_number: requestNumber,
        p_tracking_token: trackingToken
      });
      if (error) throw error;
      if (!data) {
        showState('not-found');
        return;
      }
      lastStatus = data.status;
      renderBulkStatus(data);
    } catch (error) {
      console.error('[Bulk Tracking] Status lookup failed:', error);
      if (lastStatus === null) {
        const message = document.querySelector('#status-not-found p');
        if (message) message.textContent = 'We could not load this request right now. Please refresh and try again.';
        showState('not-found');
      }
    } finally {
      loading = false;
    }
  }

  refreshStatus();
  window.setInterval(() => {
    if (!document.hidden) refreshStatus();
  }, 15000);
  window.addEventListener('focus', refreshStatus);
});

// PostgreSQL returns a local wall-clock time (HH:mm:ss), not a UTC timestamp.
function formatBulkPickupTime(value) {
  const match = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(String(value ?? ''));
  if (!match) return '—';
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return '—';
  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}

function renderBulkStatus(request) {
  if (request.status === 'pending_approval') {
    showState('pending');
    return;
  }

  if (request.status === 'approved') {
    const total = document.getElementById('status-total');
    const pickup = document.getElementById('status-pickup-date');
    const pickupTime = document.getElementById('status-pickup-time');
    if (pickupTime) pickupTime.textContent = formatBulkPickupTime(request.pickup_time);
    if (total) total.textContent = `RM ${Number(request.estimated_total || 0).toFixed(2)}`;
    if (pickup) {
      const date = new Date(`${request.pickup_date}T00:00:00`);
      pickup.textContent = Number.isNaN(date.getTime())
        ? request.pickup_date
        : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }

    const paymentStatus = String(request.payment_status || 'unpaid').toLowerCase();
    const paymentStatusEl = document.getElementById('status-payment-status');
    if (paymentStatusEl) {
      paymentStatusEl.textContent = paymentStatus === 'paid'
        ? 'Paid'
        : paymentStatus === 'pending'
          ? 'Payment Pending'
          : paymentStatus === 'failed'
            ? 'Payment Failed'
            : 'Unpaid';
    }

    // Approval remains valid even if payment fails. Render the verified payment
    // state separately, using the existing bulk status card and styles.
    const paid = paymentStatus === 'paid';
    const failed = paymentStatus === 'failed';
    const pending = paymentStatus === 'pending';
    const canPay = ['unpaid', 'pending', 'failed'].includes(paymentStatus);

    // Display only the queue number already assigned by the database after
    // verified payment. Never generate or guess a customer-side queue number.
    const queueNumber = String(request.queue_number || '').trim();
    const showQueueNumber = paid && queueNumber.length > 0;
    const queueRow = document.getElementById('status-queue-row');
    const queueNumberEl = document.getElementById('status-queue-number');

    if (queueRow) {
      queueRow.hidden = !showQueueNumber;
      queueRow.style.display = showQueueNumber ? 'flex' : 'none';
    }
    if (queueNumberEl) {
      queueNumberEl.textContent = showQueueNumber ? queueNumber : '—';
    }

    const preparationLabels = { scheduled: 'Scheduled', preparing: 'Preparing', ready: 'Ready for Pickup', completed: 'Completed' };
    const preparation = String(request.preparation_status || '');
    const preparationRow = document.getElementById('status-preparation-row');
    const preparationEl = document.getElementById('status-preparation-status');
    const showPreparation = paid && Object.prototype.hasOwnProperty.call(preparationLabels, preparation);
    if (preparationRow) {
      preparationRow.hidden = !showPreparation;
      preparationRow.style.display = showPreparation ? '' : 'none';
    }
    if (preparationEl) preparationEl.textContent = showPreparation ? preparationLabels[preparation] : '';

    const card = document.getElementById('status-approved');
    if (card) {
      card.classList.toggle('status-approved', !failed && !pending);
      card.classList.toggle('status-rejected', failed);
      card.classList.toggle('status-pending', pending);
      const icon = card.querySelector('.status-icon i');
      const heading = card.querySelector('h2');
      const description = card.querySelector('p');
      if (icon) icon.className = failed ? 'ph ph-x-circle' : pending ? 'ph ph-clock' : 'ph ph-check-circle';
      if (heading) heading.textContent = paid ? 'Payment Successful!' : failed ? 'Payment Failed' : pending ? 'Payment Pending' : 'Order Approved!';
      if (description) description.textContent = paid
        ? 'Your approved bulk order payment has been verified.'
        : failed
          ? 'Your payment was unsuccessful. Your bulk order remains approved.'
          : pending
            ? 'Your bulk order is approved. We are waiting for payment verification.'
            : 'Your bulk order has been approved. Please complete payment to confirm your order.';
    }

    let note = document.getElementById('bulk-payment-note');
    if (card && !note) {
      note = document.createElement('p');
      note.id = 'bulk-payment-note';
      card.appendChild(note);
    }
    if (note) {
      note.textContent = paid
        ? ({
          scheduled: 'Your order is confirmed. Staff will prepare your drinks for the scheduled pickup.',
          preparing: 'Staff is preparing your bulk order.',
          ready: 'Your bulk order is ready for pickup.',
          completed: 'Your bulk order has been collected. Thank you!'
        }[preparation] || 'Payment received. Your bulk order is marked as PAID.')
        : failed
          ? 'Your previous payment attempt failed. You can retry through the same secure ToyyibPay checkout.'
          : pending
            ? 'Please wait for confirmation or continue to your existing payment if it has not been completed.'
            : 'Your request is approved. Please proceed to payment to confirm your order.';
    }
    
    // --- ADDED: CONNECT THE PAYMENT BUTTON ---
    const payButton = document.getElementById('status-pay-btn');
    if (payButton) {
      // Explicit display is needed because .status-btn sets display: flex.
      payButton.hidden = !canPay;
      payButton.style.display = canPay ? '' : 'none';
      if (!canPay) { showState('approved'); return; }

      // Keep the active payment request locked across polling refreshes.
      if (payButton.disabled) { showState('approved'); return; }
      const buttonLabel = failed ? 'Retry Payment' : pending ? 'Continue to Payment' : 'Proceed to Payment';
      payButton.innerHTML = '<i class="ph ph-credit-card"></i> ' + buttonLabel;
      // Remove any old event listeners to prevent multiple clicks
      const newPayButton = payButton.cloneNode(true);
      payButton.parentNode.replaceChild(newPayButton, payButton);

      newPayButton.addEventListener('click', async () => {
        const originalText = newPayButton.innerHTML;
        newPayButton.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Connecting to ToyyibPay...';
        newPayButton.disabled = true;

        try {
          if (typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_ANON_KEY === 'undefined') {
            throw new Error('Payment configuration is unavailable.');
          }
          const returnPage = new URL('bulk-status.html', window.location.href);
          returnPage.searchParams.set('ref', request.request_number);
          returnPage.searchParams.set('token', trackingToken);
          const response = await fetch(SUPABASE_URL + '/functions/v1/create-toyyibpay-bill', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': SUPABASE_ANON_KEY
            },
            body: JSON.stringify({
              kind: 'bulk',
              order_key: request.request_number,
              tracking_token: trackingToken,
              return_page: returnPage.href
            })
          });

          const data = await response.json();

          if (response.ok && data.payment_url) {
            const target = new URL(data.payment_url);
            if (target.origin !== 'https://dev.toyyibpay.com') throw new Error('Invalid payment URL');
            window.location.assign(target.href);
          } else {
            alert(`Payment Error: ${data.error || 'Failed to create bill'}`);
            newPayButton.innerHTML = originalText;
            newPayButton.disabled = false;
          }
        } catch (error) {
          console.error('Payment error:', error);
          alert('Network error. Please try again.');
          newPayButton.innerHTML = originalText;
          newPayButton.disabled = false;
        }
      });
    }
    // -----------------------------------------

    showState('approved');
    return;
  }

  if (request.status === 'rejected') {
    const reason = document.getElementById('status-reason-text');
    if (reason) reason.textContent = request.rejection_reason || 'No reason provided by admin.';
    showState('rejected');
    return;
  }

  showState('not-found');
}

function showState(state) {
  ['loading', 'pending', 'approved', 'rejected', 'not-found'].forEach(name => {
    const element = document.getElementById(`status-${name}`);
    if (element) element.style.display = name === state ? 'block' : 'none';
  });
}