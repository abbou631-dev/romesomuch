-- When the WhatsApp bot sent the free guides link, so it goes once; the bot
-- asks the trip questions in the chat until then (server/bot.js, answer).
ALTER TABLE trip_leads ADD COLUMN guide_sent_at TEXT;
