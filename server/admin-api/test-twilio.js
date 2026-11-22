
require("dotenv").config();

const twilio = require("twilio");

const client = twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);

function formatWhatsAppRecipient(value) {
  if (!value) {
    throw new Error("TEST_WHATSAPP_TO is missing from .env");
  }

  let cleaned = String(value).replace(/\D/g, "");

  if (cleaned.startsWith("0")) {
    cleaned = `60${cleaned.substring(1)}`;
  } else if (!cleaned.startsWith("60")) {
    cleaned = `60${cleaned}`;
  }

  return `whatsapp:+${cleaned}`;
}

async function sendTestMessage() {
  try {
    const recipient = formatWhatsAppRecipient(process.env.TEST_WHATSAPP_TO);

    const message = await client.messages.create({
      from: process.env.TWILIO_WHATSAPP_FROM,
      to: recipient,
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

    if (error.code === 63015) {
      console.error(
        "Fix: send 'join past-we' from TEST_WHATSAPP_TO to the Sandbox number shown in Twilio Console, and wait for the join confirmation."
      );
    }
  }
}

sendTestMessage();
