/* =========================================================
   BULK STATUS PAGE LOGIC
========================================================= */

document.addEventListener('DOMContentLoaded', () => {
  
  // 1. Get Reference Number from URL
  const urlParams = new URLSearchParams(window.location.search);
  const refNumber = urlParams.get('ref');

  const refEl = document.getElementById('status-ref');
  
  if (refEl) {
    refEl.textContent = refNumber || 'Unknown';
  }

  if (!refNumber) {
    showState('not_found');
    return;
  }

  // 2. Fetch Request from localStorage (Demo mode)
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

      // Setup the Pay Button to go straight to ToyyibPay
      const payBtn = document.getElementById('status-pay-btn');
      
      payBtn.addEventListener('click', async () => {
        
        // Show loading state on button
        const originalText = payBtn.innerHTML;
        payBtn.innerHTML = '<i class="ph ph-spinner-gap ph-spin"></i> Connecting to ToyyibPay...';
        payBtn.disabled = true;

        try {
          // Provide fallback values in case they are missing in localStorage
          const email = request.customer_email || "customer@example.com";
          const phone = request.customer_phone || "0123456789";
          const amount = Number(request.estimated_total) || 0;

          // ✅ FIXED URL HERE (Removed YOUR_SUPABASE_URL placeholder)
          const response = await fetch('https://oxbsomwdiaojhptewbks.supabase.co/functions/v1/create-toyyibpay-bill', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': 'sb_publishable_r904wCgVF2-LjaAWYk6m7Q_phdf5_Wn' 
            },
            body: JSON.stringify({
              order_number: request.request_number,
              customer_name: request.customer_name || "Bulk Customer",
              customer_email: email,
              customer_phone: phone,
              amount: amount
            })
          });

          // Check if the response is NOT ok, and extract the REAL error
          if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.error || `Server error: ${response.status}`);
          }

          const data = await response.json();

          if (data.payment_url) {
            // Redirect to the REAL ToyyibPay page
            window.location.href = data.payment_url;
          } else {
            throw new Error("No payment URL returned from server.");
          }
        } catch (error) {
          console.error('Payment error:', error);
          // Show the actual error message
          alert(`Payment Failed: ${error.message}`); 
          payBtn.innerHTML = originalText;
          payBtn.disabled = false;
        }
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