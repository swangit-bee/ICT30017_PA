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

  <!-- RIPPLE RINGS -->
  <span class="chatbot-ripple ripple-1"></span>
  <span class="chatbot-ripple ripple-2"></span>

  <!-- LOGO ICON -->
  <img
    src="assets/images/Mcafe_logo.png"
    alt="M Coffee"
    class="chatbot-logo"
  />

</button>

    <div
      id="chatbot-popup"
      class="chatbot-popup"
    >

      <div class="chatbot-header">

        <div class="chatbot-header-info">

       <div class="chatbot-avatar">
        <img
    src="assets/images/Mcafe_logo.png"
    alt="M Coffee"
    class="chatbot-avatar-logo"
                />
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
    <img
      src="assets/images/Mcafe_logo.png"
      alt="M Coffee"
      class="chat-avatar-logo"
    />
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