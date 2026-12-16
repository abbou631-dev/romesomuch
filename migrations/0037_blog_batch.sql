-- The Message Batches job Claude is running for an article (server/blog.js advance); NULL when none.
ALTER TABLE blog_posts ADD COLUMN batch_id TEXT;
