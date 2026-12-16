-- What Claude cost for an article, in US dollars at list prices: the last generation and all of them together.
ALTER TABLE blog_posts ADD COLUMN cost_usd REAL;
ALTER TABLE blog_posts ADD COLUMN cost_total_usd REAL;
