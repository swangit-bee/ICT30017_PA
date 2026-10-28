/* =========================================================
   AI CHATBOT WIDGET (with Groq AI)
========================================================= */

const chatbotToggle =
  document.getElementById('chatbot-toggle');

const chatbotPopup =
  document.getElementById('chatbot-popup');

const chatbotClose =
  document.getElementById('chatbot-close');

const chatbotInput =
  document.getElementById('chatbot-input');

const chatbotSend =
  document.getElementById('chatbot-send');

const chatbotMessages =
  document.getElementById('chatbot-messages');


/* =========================================================
   CONFIGURATION
========================================================= */

const CHATBOT_API_URL =
  'https://mcoffee-chatbot.sitihasya05.workers.dev';

/* Persist history + rendered messages in sessionStorage
   so the chat survives page navigation but resets
   when the tab is closed. */

const HISTORY_KEY = 'mcoffee_chat_history';
const MESSAGES_KEY = 'mcoffee_chat_messages';
const OPEN_KEY = 'mcoffee_chat_open';

function loadHistory() {
  try {
    return JSON.parse(sessionStorage.getItem(HISTORY_KEY)) || [];
  } catch {
    return [];
  }
}

function saveHistory() {
  try {
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(conversationHistory));
  } catch {}
}

function loadMessages() {
  try {
    return JSON.parse(sessionStorage.getItem(MESSAGES_KEY)) || [];
  } catch {
    return [];
  }
}

function saveMessages(extra) {
  try {
    const all = [...loadMessages(), ...(extra ? [extra] : [])];
    /* Cap so it doesn't grow forever */
    const capped = all.slice(-50);
    sessionStorage.setItem(MESSAGES_KEY, JSON.stringify(capped));
  } catch {}
}

let conversationHistory = loadHistory();


/* =========================================================
   OPEN / CLOSE CHAT
========================================================= */

function openChatbot() {

  chatbotPopup.classList.add('active');

  /* hide the ripple rings */
  chatbotToggle?.classList.add('active');

  sessionStorage.setItem(OPEN_KEY, '1');

  setTimeout(() => {

    chatbotInput.focus();

  }, 300);
}

function closeChatbot() {

  chatbotPopup.classList.remove('active');

  /* show the ripple rings again */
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
   ADD MESSAGE
========================================================= */

function addMessage(text, sender = 'bot') {

  const messageDiv =
    document.createElement('div');

  messageDiv.className = `chat-message ${sender}`;

  /* Different avatar for bot vs user */

  const avatarHTML =
    sender === 'user'
      ? `<i class="ph ph-user"></i>`
      : `<img
           src="assets/images/Mcafe_logo.png"
           alt="M Coffee"
           class="chat-avatar-logo"
         />`;

  messageDiv.innerHTML = `

    <div class="chat-avatar">
      ${avatarHTML}
    </div>

    <div class="chat-bubble">
      ${text}
    </div>
  `;

  chatbotMessages.appendChild(messageDiv);

  chatbotMessages.scrollTop =
    chatbotMessages.scrollHeight;
}


/* =========================================================
   TYPING INDICATOR
========================================================= */

function showTypingIndicator() {

  const typingDiv =
    document.createElement('div');

  typingDiv.className = 'chat-message bot';
  typingDiv.id = 'typing-indicator';

  typingDiv.innerHTML = `

    <div class="chat-avatar">
      <img
        src="assets/images/Mcafe_logo.png"
        alt="M Coffee"
        class="chat-avatar-logo"
      />
    </div>
  

    <div class="chat-bubble">

      <div class="typing-indicator">

        <span></span>
        <span></span>
        <span></span>

      </div>

    </div>
  `;

  chatbotMessages.appendChild(typingDiv);

  chatbotMessages.scrollTop =
    chatbotMessages.scrollHeight;
}

function removeTypingIndicator() {

  const typing =
    document.getElementById('typing-indicator');

  if (typing) {

    typing.remove();
  }
}


/* =========================================================
   SEND MESSAGE (with AI)
========================================================= */

async function sendMessage() {

  const text =
    chatbotInput.value.trim();

  if (!text) return;

  addMessage(text, 'user');
  saveMessages({ sender: 'user', text });

  conversationHistory.push({
    role: 'user',
    content: text
  });
  saveHistory();

  chatbotInput.value = '';

  showTypingIndicator();

  chatbotInput.disabled = true;
  chatbotSend.disabled = true;

  try {

    const response = await fetch(CHATBOT_API_URL, {

      method: 'POST',

      headers: {
        'Content-Type': 'application/json'
      },

      body: JSON.stringify({
        message: text,
        history: conversationHistory.slice(-6)
      })
    });

    const data = await response.json();

    removeTypingIndicator();

    const reply =
      data.reply
      || 'Sorry, I could not respond.';

    addMessage(reply, 'bot');
    saveMessages({ sender: 'bot', text: reply });

    conversationHistory.push({
      role: 'assistant',
      content: reply
    });

    if (conversationHistory.length > 12) {

      conversationHistory =
        conversationHistory.slice(-12);
    }
    saveHistory();

  } catch (error) {

    removeTypingIndicator();

    const fallback =
      'Sorry, I am having trouble connecting. Please try again ☕';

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
   RESTORE PERSISTED MESSAGES
========================================================= */

function restoreMessages() {

  if (!chatbotMessages) return;

  const saved = loadMessages();
  if (!saved.length) return;

  /* Clear the default hardcoded greeting first */
  chatbotMessages.innerHTML = '';

  saved.forEach(msg => addMessage(msg.text, msg.sender));
}

/* Reopen popup if it was open before navigation */
function restoreOpenState() {
  if (sessionStorage.getItem(OPEN_KEY) === '1') {
    openChatbot();
  }
}


/* =========================================================
   EVENT LISTENERS
========================================================= */

chatbotSend?.addEventListener('click', sendMessage);

chatbotInput?.addEventListener('keypress', (e) => {

  if (e.key === 'Enter') {

    sendMessage();
  }
});


/* =========================================================
   INIT — runs immediately, DOMContentLoaded has already fired
========================================================= */

restoreMessages();
restoreOpenState();