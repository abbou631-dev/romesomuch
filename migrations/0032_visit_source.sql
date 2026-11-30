-- Where the visitor arrived from on the visit that ended in a booking, read by
-- the site from the referrer (chatgpt, google, instagram…; see VISITS in
-- server/tour-sources.js), and the first page they landed on. Separate from
-- `source`, which is what the guest says when asked.
ALTER TABLE tour_bookings ADD COLUMN visit_source TEXT;
ALTER TABLE tour_bookings ADD COLUMN landing_page TEXT;
