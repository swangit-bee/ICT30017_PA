/* Secure customer bulk-order tracking.
   A request reference alone is never sufficient: the private token is required. */

document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  const requestNumber = params.get('ref');
  const trackingToken = params.get('token');
  const refEl = document.getElementById('status-ref');
  const payButton = document.getElementById('status-pay-btn');

  if (refEl) refEl.textContent = requestNumber || 'Unknown';
  if (payButton) payButton.hidden = true;

  if (!requestNumber || !trackingToken || !window.bulkSupabaseClient) {
    showState('not_found');
    return;
  }

  let lastStatus = null;
  let polling = false;

  async function loadStatus() {
    if (polling) return;
    polling = true;
    try {
      const { data, error } = await window.bulkSupabaseClient.rpc(
        'get_bulk_order_tracking',
        {
          p_request_number: requestNumber,
          p_tracking_token: trackingToken
        }
      );
      if (error) throw error;

      const request = Array.isArray(data) ? data[0] : data;
      if (!request?.request_number) {
        showState('not_found');
        return;
      }

      if (request.status !== lastStatus) {
        lastStatus = request.status;
        renderRequestStatus(request);
      } else if (request.status === 'pending_approval') {
        showState('pending');
      }
    } catch (error) {
      console.error('[Bulk Tracking] Could not load status:', error);
      if (lastStatus === null) showState('not_found');
    } finally {
      polling = false;
    }
  }

  loadStatus();
  window.setInterval(() => {
    if (!document.hidden) loadStatus();
  }, 15000);
  window.addEventListener('focus', loadStatus);
});

function renderRequestStatus(request) {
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
        : date.toLocaleDateString('en-GB', {
            day: 'numeric', month: 'short', year: 'numeric'
          });
    }

    const payButton = document.getElementById('status-pay-btn');
    if (payButton) payButton.hidden = true;

    const approvedCard = document.getElementById('status-approved');
    if (approvedCard && !document.getElementById('bulk-payment-note')) {
      const note = document.createElement('p');
      note.id = 'bulk-payment-note';
      note.textContent = 'Your request is approved. M Coffee will provide the payment instructions separately.';
      approvedCard.appendChild(note);
    }
    showState('approved');
    return;
  }

  if (request.status === 'rejected') {
    const reason = document.getElementById('status-reason-text');
    if (reason) reason.textContent = request.rejection_reason || 'No reason provided.';
    showState('rejected');
    return;
  }

  showState('not_found');
}

function showState(state) {
  ['loading', 'pending', 'approved', 'rejected', 'not-found'].forEach(name => {
    const element = document.getElementById(`status-${name}`);
    if (element) element.style.display = 'none';
  });
  const target = document.getElementById(`status-${state.replace('_', '-')}`);
  if (target) target.style.display = 'block';
}
