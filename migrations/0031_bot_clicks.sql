-- Taps on the links the WhatsApp bot sends (functions/w/[[path]].js): who,
-- which page, from which message (chat, followup, a sequence step).
CREATE TABLE bot_clicks (
  id INTEGER PRIMARY KEY,
  subscriber_id TEXT NOT NULL,
  target TEXT NOT NULL,
  campaign TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX bot_clicks_subscriber ON bot_clicks (subscriber_id);
CREATE INDEX bot_clicks_created ON bot_clicks (created_at);
