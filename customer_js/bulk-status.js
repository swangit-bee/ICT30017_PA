/* =========================================================
   BULK STATUS PAGE LOGIC
========================================================= */

document.addEventListener('DOMContentLoaded', () => {
  
  // 1. Get Reference Number from URL
  const urlParams = new URLSearchParams(window.location.search);
  const refNumber = urlParams.get('ref');

  const refEl = document.getElementById('status-ref');
  const loadingEl = document.getElementById('status-loading');
  
  if (refEl) {
    refEl.textContent = refNumber || 'Unknown';
  }

  if (!refNumber) {
    showState('not_found');
    return;
  }

  // 2. Fetch Request from localStorage (Demo mode)
  // In the final version, this will be a fetch() to Supabase.
  setTimeout(() => {
    
    const allRequests = JSON.parse(localStorage.getItem('bulk_order_requests')) || [];
    const request = allRequests.find(r => r.request_number === refNumber);

    if (!request) {
      showState('not_found');
      return;
    }

    // 3. Show the correct UI state based on status
    if (request.status === 'pending_approval') {
      showState('pending');
    } 
    else if (request.status === 'approved') {
      
      // Populate summary data
      document.getElementById('status-total').textContent = `RM ${Number(request.estimated_total).toFixed(2)}`;
      
      // Format date (e.g., "26 Oct 2026")
      const dateObj = new Date(request.pickup_date);
      const formattedDate = dateObj.toLocaleDateString('en-GB', {
        day: 'numeric', month: 'short', year: 'numeric'
      });
      document.getElementById('status-pickup-date').textContent = formattedDate;

      // Setup the Pay Button
      const payBtn = document.getElementById('status-pay-btn');
      payBtn.addEventListener('click', () => {
        // Redirect to our fake payment gateway (simulating ToyyibPay)
        window.location.href = `payment-gateway.html?ref=${refNumber}&amount=${request.estimated_total}`;
      });

      showState('approved');
    } 
    else if (request.status === 'rejected') {
      
      document.getElementById('status-reason-text').textContent = request.rejection_reason || 'No reason provided by admin.';
      showState('rejected');
    } 
    else {
      showState('not_found');
    }

  }, 800); // Fake delay to show the loading spinner
});

/* =========================================================
   HELPER TO SWITCH STATES
========================================================= */

function showState(state) {
  document.getElementById('status-loading').style.display = 'none';
  document.getElementById('status-pending').style.display = 'none';
  document.getElementById('status-approved').style.display = 'none';
  document.getElementById('status-rejected').style.display = 'none';
  document.getElementById('status-not-found').style.display = 'none';

  document.getElementById(`status-${state}`).style.display = 'block';
}