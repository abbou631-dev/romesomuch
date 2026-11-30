-- When the quick nudge went to a lead who got the guide and did not answer
-- the first question within two minutes (server/bot.js runFollowups).
ALTER TABLE trip_leads ADD COLUMN nudge_sent_at TEXT;
