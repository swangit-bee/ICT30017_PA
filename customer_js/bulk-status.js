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
        : 'Your request is approved. ToyyibPay is disabled in this demo; no payment is collected. Payment remains unpaid until a real provider integration is configured.';
    }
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
