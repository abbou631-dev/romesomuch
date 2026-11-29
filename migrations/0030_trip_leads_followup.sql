-- When the one follow-up went to a lead who stopped answering (server/bot.js).
ALTER TABLE trip_leads ADD COLUMN followup_sent_at TEXT;
