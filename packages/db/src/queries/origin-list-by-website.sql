SELECT id, website_id, origin, wildcard, enabled, created_at
FROM allowed_origins WHERE website_id = :websiteId ORDER BY origin
