import { task } from "@trigger.dev/sdk/v3";
import Anthropic from "@anthropic-ai/sdk";
import twilio from "twilio";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

// 24-hour follow-up — scheduled as a separate task so handle-new-lead completes cleanly
export const followUp = task({
  id: "follow-up",
  run: async (payload) => {
    const { leadName, leadPhone, businessName } = payload;

    await twilioClient.messages.create({
      body: `Hi ${leadName}, just following up from ${businessName}. Still happy to help — when's a good time for a quick call?`,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: leadPhone,
    });
  },
});

// Fires when a new lead comes in (missed call or web form)
export const handleNewLead = task({
  id: "handle-new-lead",
  run: async (payload) => {
    const { leadName, leadPhone, leadMessage, businessName, ownerPhone } = payload;

    // Generate personalised AI response
    const response = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 300,
      messages: [
        {
          role: "user",
          content: `You are responding on behalf of ${businessName}, a local trade business.
A new lead just came in from ${leadName} who said: "${leadMessage || "I'd like to get a quote"}".
Write a short, friendly SMS response (under 160 chars) that acknowledges their enquiry, says someone will call them shortly, and asks for a good time to call.
Just write the SMS text, nothing else.`,
        },
      ],
    });

    const smsText = response.content[0].text;

    // Send AI response to lead within 60 seconds
    await twilioClient.messages.create({
      body: smsText,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: leadPhone,
    });

    // Notify the business owner
    await twilioClient.messages.create({
      body: `New lead from ${leadName} (${leadPhone}): "${leadMessage || "requested a quote"}". They've been sent an auto-reply.`,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: ownerPhone,
    });

    // Schedule follow-up in 24 hours as a separate task run
    await followUp.trigger(
      { leadName, leadPhone, businessName },
      { delay: "24h" }
    );
  },
});
