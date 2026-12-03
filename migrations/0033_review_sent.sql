-- When the day-after Tripadvisor review request went out (server/tours.js sendReminders).
-- Bookings before today count as already asked: past guests get the one-off send instead.
ALTER TABLE tour_bookings ADD COLUMN review_sent_at TEXT;
UPDATE tour_bookings SET review_sent_at = datetime('now') WHERE date < date('now', '-1 day');
