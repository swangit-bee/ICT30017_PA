/* Customer bulk-order tracking.
   Status is retrieved only when the request reference and private tracking token match.
   Payment remains separate from approval and is not simulated here. */

document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  const requestNumber = params.get('ref');
  const trackingToken = params.get('token');
  const refEl = document.getElementById('status-ref');
  const payButton = document.getElementById('status-pay-btn');

  if (refEl) refEl.textContent = requestNumber || 'Unknown';
  if (payButton) payButton.hidden = true;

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

function renderBulkStatus(request) {
  if (request.status === 'pending_approval') {
    showState('pending');
    return;
  }

  if (request.status === 'approved') {
    const total = document.getElementById('status-total');
    const pickup = document.getElementById('status-pickup-date');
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

    const card = document.getElementById('status-approved');
    let note = document.getElementById('bulk-payment-note');
    if (card && !note) {
      note = document.createElement('p');
      note.id = 'bulk-payment-note';
      card.appendChild(note);
    }
    if (note) {
      note.textContent = paymentStatus === 'paid'
        ? 'Payment received. Your bulk order is marked as PAID.'
        : 'Your request is approved. Please proceed to payment to confirm your order.';
    }
    
    // --- ADDED: CONNECT THE PAYMENT BUTTON ---
    const payButton = document.getElementById('status-pay-btn');
    if (payButton) {
      payButton.hidden = paymentStatus === 'paid'; // Hide button if already paid
      
      // Keep the active payment request locked across polling refreshes.
      if (payButton.disabled) { showState('approved'); return; }
      // Remove any old event listeners to prevent multiple clicks
      const newPayButton = payButton.cloneNode(true);
      payButton.parentNode.replaceChild(newPayButton, payButton);

      newPayButton.addEventListener('click', async () => {
        const originalText = newPayButton.innerHTML;
        newPayButton.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Connecting to ToyyibPay...';
        newPayButton.disabled = true;

        try {
          const response = await fetch('https://oxbsomwdiaojhptewbks.supabase.co/functions/v1/create-toyyibpay-bill', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': 'sb_publishable_r904wCgVF2-LjaAWYk6m7Q_phdf5_Wn' 
            },
            body: JSON.stringify({
              kind: 'bulk',
              order_key: request.request_number,
              tracking_token: new URLSearchParams(window.location.search).get('token'),
              return_page: new URL('bulk-status.html', window.location.href).href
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