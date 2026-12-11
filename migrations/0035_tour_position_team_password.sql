-- Order of the experiences in the CRM (drag and drop on Esperienze); NULL = after the others, by title.
ALTER TABLE tours ADD COLUMN position INTEGER;
-- A team member's own CRM password (PBKDF2, "pbkdf2$<iterations>$<salt hex>$<hash hex>"), set by the owner. NULL = sign in by emailed link only.
ALTER TABLE team_members ADD COLUMN password_hash TEXT;
