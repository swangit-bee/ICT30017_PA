/* =========================================================
   AI CHATBOT WIDGET (with Groq AI & Order Tracking)
========================================================= */

const chatbotToggle = document.getElementById('chatbot-toggle');
const chatbotPopup = document.getElementById('chatbot-popup');
const chatbotClose = document.getElementById('chatbot-close');
const chatbotInput = document.getElementById('chatbot-input');
const chatbotSend = document.getElementById('chatbot-send');
const chatbotMessages = document.getElementById('chatbot-messages');

/* =========================================================
   CONFIGURATION
========================================================= */

const CHATBOT_API_URL = 'https://mcoffee-chatbot.sitihasya05.workers.dev';

const HISTORY_KEY = 'mcoffee_chat_history';
const MESSAGES_KEY = 'mcoffee_chat_messages';
const OPEN_KEY = 'mcoffee_chat_open';

function loadHistory() {
  try { return JSON.parse(sessionStorage.getItem(HISTORY_KEY)) || []; } catch { return []; }
}
function saveHistory() {
  try { sessionStorage.setItem(HISTORY_KEY, JSON.stringify(conversationHistory)); } catch {}
}
function loadMessages() {
  try { return JSON.parse(sessionStorage.getItem(MESSAGES_KEY)) || []; } catch { return []; }
}
function saveMessages(extra) {
  try {
    const all = [...loadMessages(), ...(extra ? [extra] : [])];
    const capped = all.slice(-50);
    sessionStorage.setItem(MESSAGES_KEY, JSON.stringify(capped));
  } catch {}
}

let conversationHistory = loadHistory();

/* =========================================================
   DYNAMIC SUPABASE LOADER
   (Ensures Supabase works even on pages without the CDN)
========================================================= */

async function getSupabaseClient() {
  if (window.supabaseClient) return window.supabaseClient;

  if (window.supabase && typeof SUPABASE_URL !== 'undefined') {
    window.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    return window.supabaseClient;
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
    script.onload = () => {
      const configScript = document.createElement('script');
      configScript.src = 'admin-js/supabase-config.js';
      configScript.onload = () => {
        if (window.supabase && typeof SUPABASE_URL !== 'undefined') {
          window.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
          resolve(window.supabaseClient);
        } else {
          reject(new Error("Config variables still missing."));
        }
      };
      configScript.onerror = () => reject(new Error("Failed to load Supabase config."));
      document.body.appendChild(configScript);
    };
    script.onerror = () => reject(new Error("Failed to load Supabase library."));
    document.body.appendChild(script);
  });
}

/* =========================================================
   OPEN / CLOSE CHAT
========================================================= */

function openChatbot() {
  chatbotPopup.classList.add('active');
  chatbotToggle?.classList.add('active');
  sessionStorage.setItem(OPEN_KEY, '1');
  setTimeout(() => { chatbotInput.focus(); }, 300);
}

function closeChatbot() {
  chatbotPopup.classList.remove('active');
  chatbotToggle?.classList.remove('active');
  sessionStorage.setItem(OPEN_KEY, '0');
}

chatbotToggle?.addEventListener('click', () => {
  if (chatbotPopup.classList.contains('active')) {
    closeChatbot();
  } else {
    openChatbot();
  }
});

chatbotClose?.addEventListener('click', closeChatbot);

/* =========================================================
   ADD MESSAGE & TYPING
========================================================= */

function addMessage(text, sender = 'bot') {
  const messageDiv = document.createElement('div');
  messageDiv.className = `chat-message ${sender}`;

  const avatarHTML = sender === 'user'
      ? `<i class="ph ph-user"></i>`
      : `<img src="assets/images/Mcafe_logo.png" alt="M Coffee" class="chat-avatar-logo" />`;

  messageDiv.innerHTML = `
    <div class="chat-avatar">${avatarHTML}</div>
    <div class="chat-bubble">${text}</div>
  `;

  chatbotMessages.appendChild(messageDiv);
  chatbotMessages.scrollTop = chatbotMessages.scrollHeight;
}

function showTypingIndicator() {
  const typingDiv = document.createElement('div');
  typingDiv.className = 'chat-message bot';
  typingDiv.id = 'typing-indicator';

  typingDiv.innerHTML = `
    <div class="chat-avatar">
      <img src="assets/images/Mcafe_logo.png" alt="M Coffee" class="chat-avatar-logo" />
    </div>
    <div class="chat-bubble">
      <div class="typing-indicator">
        <span></span><span></span><span></span>
      </div>
    </div>
  `;

  chatbotMessages.appendChild(typingDiv);
  chatbotMessages.scrollTop = chatbotMessages.scrollHeight;
}

function removeTypingIndicator() {
  const typing = document.getElementById('typing-indicator');
  if (typing) typing.remove();
}

/* =========================================================
   SEND MESSAGE (with AI & Order Tracking)
========================================================= */

async function sendMessage() {
  const text = chatbotInput.value.trim();
  if (!text) return;

  // 1. ADD USER MESSAGE TO UI
  addMessage(text, 'user');
  saveMessages({ sender: 'user', text });

  // 2. DETECT ORDER ID + TOKEN FORMAT
  const parts = text.trim().split(' ');
  const isTrackingRequest = parts.length === 2 && /^A-\d{6}-\d{5}$/i.test(parts[0]);

  if (isTrackingRequest) {
    chatbotInput.value = '';
    showTypingIndicator();
    chatbotInput.disabled = true;
    chatbotSend.disabled = true;

    try {
      const orderId = parts[0];
      const token = parts[1];

      const sbClient = await getSupabaseClient();

      // DIRECT TABLE QUERY (matching her columns)
      const { data, error } = await sbClient
        .from('orders')
        .select('status, queue_number, estimated_minutes') 
        .eq('order_number', orderId)
        .eq('tracking_token', token)
        .maybeSingle();

      removeTypingIndicator();

      if (error || !data) {
        let failMsg = "I couldn't find an order with that ID and Token. Please double-check your receipt and try again! ☕";
        
        // Show exact error if there is one
        if (error) failMsg = `Error: ${error.message}`; 
        
        addMessage(failMsg, 'bot');
        saveMessages({ sender: 'bot', text: failMsg });
      } else {
        const status = (data.status || '').toLowerCase();
        const queue = data.queue_number ? `#${String(data.queue_number).padStart(3, '0')}` : '';
        const mins = data.estimated_minutes ? `${data.estimated_minutes} mins` : '';

        let statusMsg = "";
        
        if (status === 'queued') {
          statusMsg = `Order ${queue} is in the queue! ☕ ${mins ? 'Estimated ready in ' + mins : ''}`;
        } else if (status === 'preparing') {
          statusMsg = `Order ${queue} is being prepared by our barista right now! ☕✨ ${mins ? 'Estimated ready in ' + mins : ''}`;
        } else if (status === 'ready') {
          statusMsg = `Order ${queue} is READY for pickup! 🏃‍♂️💨 Please collect it at the counter.`;
        } else if (status === 'completed') {
          statusMsg = `Order ${queue} has been completed. We hope you enjoyed it! ☕😊`;
        } else {
          statusMsg = `Order ${queue} status: ${data.status}`;
        }

        addMessage(statusMsg, 'bot');
        saveMessages({ sender: 'bot', text: statusMsg });
      }
    } catch (err) {
      console.error('Tracking error:', err);
      removeTypingIndicator();
      const errorMsg = "Sorry, I had trouble checking the system. Please try again or ask our staff! ☕";
      addMessage(errorMsg, 'bot');
      saveMessages({ sender: 'bot', text: errorMsg });
    } finally {
      chatbotInput.disabled = false;
      chatbotSend.disabled = false;
      chatbotInput.focus();
    }

    return; // Stop here! Don't send to Groq.
  }

  // ==========================================
  // NORMAL AI CHAT LOGIC (Groq API)
  // ==========================================
  
  conversationHistory.push({ role: 'user', content: text });
  saveHistory();

  chatbotInput.value = '';
  showTypingIndicator();

  chatbotInput.disabled = true;
  chatbotSend.disabled = true;

  try {
    const response = await fetch(CHATBOT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        history: conversationHistory.slice(-6)
      })
    });

    const data = await response.json();
    removeTypingIndicator();

    const reply = data.reply || 'Sorry, I could not respond.';
    addMessage(reply, 'bot');
    saveMessages({ sender: 'bot', text: reply });

    conversationHistory.push({ role: 'assistant', content: reply });

    if (conversationHistory.length > 12) {
      conversationHistory = conversationHistory.slice(-12);
    }
    saveHistory();

  } catch (error) {
    removeTypingIndicator();
    const fallback = 'Sorry, I am having trouble connecting. Please try again ☕';
    addMessage(fallback, 'bot');
    saveMessages({ sender: 'bot', text: fallback });
    console.error('Chatbot error:', error);
  } finally {
    chatbotInput.disabled = false;
    chatbotSend.disabled = false;
    chatbotInput.focus();
  }
}

/* =========================================================
   RESTORE PERSISTED MESSAGES & INIT
========================================================= */

function restoreMessages() {
  if (!chatbotMessages) return;
  const saved = loadMessages();
  if (!saved.length) return;
  chatbotMessages.innerHTML = '';
  saved.forEach(msg => addMessage(msg.text, msg.sender));
}

function restoreOpenState() {
  if (sessionStorage.getItem(OPEN_KEY) === '1') {
    openChatbot();
  }
}

chatbotSend?.addEventListener('click', sendMessage);
chatbotInput?.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') sendMessage();
});

restoreMessages();
restoreOpenState();