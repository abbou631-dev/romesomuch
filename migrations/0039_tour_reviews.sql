-- Reviews guests leave on the site after their experience (/review/?b=<code>&k=<ticket_token>,
-- linked from the review email). One per booking. Shown on the experience page only
-- when the guest agreed (publish = 1) and the owner pressed Pubblica in CRM Tour → Recensioni.
CREATE TABLE tour_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL UNIQUE REFERENCES tour_bookings(id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  country TEXT,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL,
  publish INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'published', 'hidden')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT
);
CREATE INDEX tour_reviews_slug ON tour_reviews (slug, status);
