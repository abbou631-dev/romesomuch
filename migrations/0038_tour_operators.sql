-- Tour operators: the people who run an experience (Studio Cassio for the
-- mosaic classes…). The owner adds them by email in CRM Tour → Operatori and
-- picks their experiences; they sign in with an emailed link, no password,
-- until access_until, and see a calendar where they close days and change the
-- start times of single days. Their changes show on the site at once.
CREATE TABLE tour_operators (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,            -- lower case
  access_until TEXT NOT NULL,            -- YYYY-MM-DD, last day the access works (6 months by default)
  session_version INTEGER NOT NULL DEFAULT 1, -- raised to sign them out everywhere
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen TEXT
);
CREATE TABLE tour_operator_tours (
  operator_id INTEGER NOT NULL REFERENCES tour_operators(id) ON DELETE CASCADE,
  slug TEXT NOT NULL REFERENCES tours(slug) ON DELETE CASCADE,
  PRIMARY KEY (operator_id, slug)
);
-- Emailed sign-in links (SHA-256 of the token), like login_links and team_links.
CREATE TABLE operator_links (
  token_hash TEXT PRIMARY KEY,
  operator_id INTEGER NOT NULL REFERENCES tour_operators(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
-- Start times of one day that differ from the experience's usual ones
-- (tours.times): JSON array of "HH:MM". Only for experiences with fixed times.
CREATE TABLE tour_day_times (
  slug TEXT NOT NULL REFERENCES tours(slug) ON DELETE CASCADE,
  date TEXT NOT NULL,
  times TEXT NOT NULL,
  PRIMARY KEY (slug, date)
);
