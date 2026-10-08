/* =========================================================
   CHATBOT LOADER
   Injects the chatbot widget into any page
   that has <div id="chatbot-placeholder"></div>
========================================================= */

document.addEventListener('DOMContentLoaded', () => {

  const placeholder =
    document.getElementById('chatbot-placeholder');

  if (!placeholder) return;

  /* INJECT WIDGET HTML */

  placeholder.innerHTML = `

    <button
      id="chatbot-toggle"
      class="chatbot-toggle"
      aria-label="Open chat"
    >
      <i class="ph ph-coffee"></i>
    </button>

    <div
      id="chatbot-popup"
      class="chatbot-popup"
    >

      <div class="chatbot-header">

        <div class="chatbot-header-info">

          <div class="chatbot-avatar">
            <i class="ph ph-coffee"></i>
          </div>

          <div>
            <h3>M Coffee Assistant</h3>
            <p>Online • Ask me anything</p>
          </div>

        </div>

        <button
          class="chatbot-close"
          id="chatbot-close"
          aria-label="Close chat"
        >
          <i class="ph ph-x"></i>
        </button>

      </div>

      <div
        id="chatbot-messages"
        class="chatbot-messages"
      >

        <div class="chat-message bot">

          <div class="chat-avatar">
            <i class="ph ph-coffee"></i>
          </div>

          <div class="chat-bubble">
            Hi there! ☕ I'm your M Coffee assistant.
            Ask me about our menu, drinks, opening hours, or anything else!
          </div>

        </div>

      </div>

      <div class="chatbot-input-area">

        <input
          type="text"
          id="chatbot-input"
          class="chatbot-input"
          placeholder="Type your message..."
          autocomplete="off"
        >

        <button
          id="chatbot-send"
          class="chatbot-send"
          aria-label="Send message"
        >
          <i class="ph ph-paper-plane-right"></i>
        </button>

      </div>

    </div>
  `;

  /* LOAD CHATBOT LOGIC AFTER HTML IS INSERTED */

  const script =
    document.createElement('script');

  script.src =
    'customer_js/chatbot.js';

  script.defer = true;

  document.body.appendChild(script);

});