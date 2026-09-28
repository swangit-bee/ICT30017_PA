/* =========================================================
   AI CHATBOT WIDGET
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
   OPEN / CLOSE CHAT
========================================================= */

function openChatbot() {

  chatbotPopup.classList.add('active');

  setTimeout(() => {

    chatbotInput.focus();

  }, 300);
}

function closeChatbot() {

  chatbotPopup.classList.remove('active');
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
   ADD MESSAGE TO CHAT
========================================================= */

function addMessage(text, sender = 'bot') {

  const messageDiv =
    document.createElement('div');

  messageDiv.className = `chat-message ${sender}`;

  const avatarIcon =
    sender === 'user'
      ? 'ph-user'
      : 'ph-coffee';

  messageDiv.innerHTML = `

    <div class="chat-avatar">
      <i class="ph ${avatarIcon}"></i>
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
   SHOW TYPING INDICATOR
========================================================= */

function showTypingIndicator() {

  const typingDiv =
    document.createElement('div');

  typingDiv.className = 'chat-message bot';
  typingDiv.id = 'typing-indicator';

  typingDiv.innerHTML = `

    <div class="chat-avatar">
      <i class="ph ph-coffee"></i>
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
   SEND MESSAGE
========================================================= */

function sendMessage() {

  const text =
    chatbotInput.value.trim();

  if (!text) return;

  // Add user message
  addMessage(text, 'user');

  // Clear input
  chatbotInput.value = '';

  // Simulate bot typing (will connect to AI later)
  showTypingIndicator();

  setTimeout(() => {

    removeTypingIndicator();

    // Placeholder response (to be replaced by AI)
    addMessage(
      'Thanks for your message! Our AI assistant will be connected soon. In the meantime, feel free to browse our menu! ☕',
      'bot'
    );

  }, 1500);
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