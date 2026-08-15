INSERT INTO allowed_origins (website_id, origin, wildcard, enabled)
VALUES (:websiteId, :origin, :wildcard, :enabled)
RETURNING id, website_id, origin, wildcard, enabled, created_at
