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

let conversationHistory = [];


/* =========================================================
   OPEN / CLOSE CHAT
========================================================= */

function openChatbot() {

  chatbotPopup.classList.add('active');

  /* hide the ripple rings */
  chatbotToggle?.classList.add('active');

  setTimeout(() => {

    chatbotInput.focus();

  }, 300);
}

function closeChatbot() {

  chatbotPopup.classList.remove('active');

  /* show the ripple rings again */
  chatbotToggle?.classList.remove('active');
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

  conversationHistory.push({
    role: 'user',
    content: text
  });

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

    conversationHistory.push({
      role: 'assistant',
      content: reply
    });

    if (conversationHistory.length > 12) {

      conversationHistory =
        conversationHistory.slice(-12);
    }

  } catch (error) {

    removeTypingIndicator();

    addMessage(
      'Sorry, I am having trouble connecting. Please try again ☕',
      'bot'
    );

    console.error('Chatbot error:', error);

  } finally {

    chatbotInput.disabled = false;
    chatbotSend.disabled = false;
    chatbotInput.focus();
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