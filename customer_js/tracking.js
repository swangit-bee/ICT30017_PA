// ========== SUPABASE CONFIGURATION ==========
// Replace with your actual Supabase credentials when ready
const SUPABASE_URL = 'https://your-project.supabase.co';
const SUPABASE_ANON_KEY = 'your-anon-key';

// Initialize Supabase client
let supabase = null;

if (typeof window.supabase !== 'undefined') {
  supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

// ========== GLOBAL VARIABLES ==========
let currentStep = 1;
let currentOrderId = null;
let statusSubscription = null;
let progressInterval = null;

// ========== GET ORDER ID FROM URL ==========
function getOrderIdFromURL() {
  const urlParams = new URLSearchParams(window.location.search);
  return urlParams.get('orderId');
}

// ========== UPDATE ORDER STATUS UI ==========
function updateOrderStatus() {
  const stepQueued = document.getElementById('stepQueued');
  const stepPreparing = document.getElementById('stepPreparing');
  const stepReady = document.getElementById('stepReady');
  const stepCompleted = document.getElementById('stepCompleted');
  const progressBar = document.getElementById('progressBar');
  const statusIcon = document.getElementById('statusIconElement');
  const statusMessage = document.getElementById('statusMessage');
  const statusCard = document.getElementById('statusCard');
  const estimatedTime = document.getElementById('estimatedTime');
  const notificationBanner = document.getElementById('readyNotificationBanner');
  
  const steps = [stepQueued, stepPreparing, stepReady, stepCompleted];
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
  
  if (progressBar) progressBar.style.width = progressPercent[currentStep - 1] + '%';
  
  if (currentStep === 1) {
    if (statusIcon) statusIcon.className = 'ph ph-hourglass-high';
    if (statusMessage) statusMessage.innerText = 'Your order has been successfully placed and is being prepared';
    if (statusCard) statusCard.classList.remove('ready-status');
    if (estimatedTime) estimatedTime.innerText = 'Estimated ready in 10-15 minutes';
  } else if (currentStep === 2) {
    if (statusIcon) statusIcon.className = 'ph ph-coffee';
    if (statusMessage) statusMessage.innerText = 'Your order is being prepared by our barista';
    if (statusCard) statusCard.classList.remove('ready-status');
    if (estimatedTime) estimatedTime.innerText = 'Estimated ready in 5-10 minutes';
  } else if (currentStep === 3) {
    if (statusIcon) statusIcon.className = 'ph ph-check-circle';
    if (statusMessage) statusMessage.innerText = 'Your order is ready for pickup!';
    if (statusCard) statusCard.classList.add('ready-status');
    if (estimatedTime) estimatedTime.innerText = 'Ready for pickup';
    
    if (notificationBanner) {
      notificationBanner.style.display = 'block';
      setTimeout(() => {
        notificationBanner.style.opacity = '1';
      }, 100);
    }
  } else if (currentStep === 4) {
    if (statusIcon) statusIcon.className = 'ph ph-check-circle';
    if (statusMessage) statusMessage.innerText = 'Order completed! Enjoy your drink!';
    if (statusCard) statusCard.classList.add('ready-status');
    if (estimatedTime) estimatedTime.innerText = 'Order completed';
  }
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

// ========== LOAD ORDER DATA ==========
async function loadOrderData() {
  const orderId = getOrderIdFromURL();
  
  if (!orderId) {
    console.log('No order ID found, using demo data');
    startDemoProgress();
    return;
  }
  
  currentOrderId = orderId;
  
  if (supabase) {
    try {
      const { data: order, error } = await supabase
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .single();
      
      if (error) throw error;
      
      const orderIdElement = document.getElementById('orderId');
      const customerEmailElement = document.getElementById('customerEmail');
      const orderTimeElement = document.getElementById('orderTime');
      
      if (orderIdElement) orderIdElement.innerText = order.order_number || order.id;
      if (customerEmailElement) customerEmailElement.innerText = order.customer_email;
      if (orderTimeElement) orderTimeElement.innerText = new Date(order.created_at).toLocaleString();
      
      if (order.status) {
        const statusMap = {
          'queued': 1, 'preparing': 2, 'ready': 3, 'completed': 4
        };
        currentStep = statusMap[order.status] || 1;
        updateOrderStatus();
      }
      
    } catch (error) {
      console.error('Error loading order:', error);
      startDemoProgress();
    }
  } else {
    startDemoProgress();
  }
}

// ========== INITIALIZE PAGE ==========
document.addEventListener('DOMContentLoaded', function() {
  console.log('Tracking page loaded');
  loadOrderData();
});