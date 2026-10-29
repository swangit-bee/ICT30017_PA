
require("dotenv").config();

const twilio = require("twilio");

const client = twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);

async function sendTestMessage() {
  try {
    const recipient = process.env.TEST_WHATSAPP_TO;

    if (!recipient) {
      throw new Error("TEST_WHATSAPP_TO is missing from .env");
    }

    const message = await client.messages.create({
      from: process.env.TWILIO_WHATSAPP_FROM,
      to: `whatsapp:${recipient}`,
      contentSid: "HXb5b62575e6e4ff6129ad7c8efe1f983e",
      contentVariables: JSON.stringify({
        1: "29 October 2026",
        2: "3:15pm"
      })
    });

    console.log("Message submitted to Twilio!");
    console.log("Message SID:", message.sid);
    console.log("Status:", message.status);
  } catch (error) {
    console.error("Twilio error code:", error.code);
    console.error("Twilio error message:", error.message);
  }
}

sendTestMessage();
