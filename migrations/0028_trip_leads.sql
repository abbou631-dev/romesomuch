-- Followers about to come to Rome, collected by the ManyChat flow (Instagram
-- comment → questions → guide on WhatsApp). The daily sequence writes to them
-- before and during their trip until they book (server/bot.js).
CREATE TABLE trip_leads (
  id INTEGER PRIMARY KEY,
  subscriber_id TEXT NOT NULL UNIQUE,    -- ManyChat contact id
  name TEXT,
  phone TEXT,                            -- with the country code, as WhatsApp gives it
  email TEXT,
  language TEXT,                         -- en, it, ...
  arrival_date TEXT,                     -- YYYY-MM-DD; null for "dreamers" without a date
  nights INTEGER,
  party TEXT,                            -- couple, friends, family, solo
  interest TEXT,                         -- food, vespa, art, hands_on, local
  source_post TEXT,                      -- the reel or post they commented on
  marketing_consent INTEGER NOT NULL DEFAULT 0, -- 1: said yes to tips before the trip
  status TEXT NOT NULL DEFAULT 'active', -- active, booked, stopped (asked to stop)
  booking_id INTEGER REFERENCES tour_bookings(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX trip_leads_arrival ON trip_leads(status, arrival_date);

-- One row per sequence message sent (or tried) to a lead, so none goes twice.
CREATE TABLE trip_lead_steps (
  lead_id INTEGER NOT NULL REFERENCES trip_leads(id) ON DELETE CASCADE,
  step TEXT NOT NULL,                    -- d21, d7, d2, arrival, after
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  error TEXT,                            -- null when ManyChat accepted it
  PRIMARY KEY (lead_id, step)
);

-- Free-text questions the bot answered, for the CRM's log and as the
-- conversation's memory on the next question.
CREATE TABLE bot_messages (
  id INTEGER PRIMARY KEY,
  subscriber_id TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  tour_slug TEXT,                        -- the experience the answer linked to
  handoff INTEGER NOT NULL DEFAULT 0,    -- 1: needs a person, the owner was emailed
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX bot_messages_subscriber ON bot_messages(subscriber_id, id);
