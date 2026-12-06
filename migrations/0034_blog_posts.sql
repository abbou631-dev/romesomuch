-- Journal articles written from the CRM (#/blog): anyone in the team gives an
-- Instagram caption and some photos, Claude writes the article (server/blog.js),
-- the owner reviews it and publishes it as a PR on a journal/<slug> branch,
-- which .github/workflows/journal-pr.yml builds and merges.
CREATE TABLE blog_posts (
  id INTEGER PRIMARY KEY,
  topic TEXT,                   -- the title or subject the author gives
  caption TEXT NOT NULL,        -- the Instagram post's text, the brief
  post_url TEXT,                -- the Instagram / TikTok link, if given
  notes TEXT,                   -- extra facts from the author (prices, hours...)
  status TEXT NOT NULL DEFAULT 'bozza',  -- bozza, revisione, modifiche, pubblicazione, pubblicato
  slug TEXT,
  title TEXT,
  seo_title TEXT,
  seo_description TEXT,
  excerpt TEXT,
  body TEXT,                    -- Markdown; photos as ![alt](foto-N), N = position
  experiences TEXT,             -- catalogue ids, "a,b,c"
  sources TEXT,                 -- what Claude checked and where, what it left out
  review_note TEXT,             -- the owner's "Chiedi modifiche" note
  error TEXT,                   -- the last failed generation or publish
  pr_url TEXT,
  created_by TEXT,              -- "owner" or the team member's name
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT,
  generated_at TEXT,
  published_at TEXT
);
CREATE INDEX blog_posts_status ON blog_posts(status);

-- The photos, already cropped to 16:9 in the browser; the file is in KV
-- (CRM_FILES, key blog/<uuid>). Position 1 is the cover.
CREATE TABLE blog_images (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES blog_posts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  file_key TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'image/jpeg',
  alt TEXT,
  credit TEXT,                  -- "*Photo: ...*" line under it, Markdown; empty = none
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX blog_images_post ON blog_images(post_id, position);
