-- Which dates visitors tap in the booking box (server/tour-interest.js), closed
-- days included. Counts only: nothing here says who tapped, or when exactly.
-- time is '' for a tap on a day, "HH:MM" for a tap on one of its start times;
-- open = 1 if the day could be booked for that many guests at that moment.
CREATE TABLE tour_date_interest (
  slug TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL DEFAULT '',
  guests INTEGER NOT NULL,
  visit TEXT NOT NULL,
  open INTEGER NOT NULL,
  n INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (slug, date, time, guests, visit, open)
);
CREATE INDEX tour_date_interest_date ON tour_date_interest (date);
