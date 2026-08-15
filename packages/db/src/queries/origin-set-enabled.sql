UPDATE allowed_origins SET enabled = :enabled WHERE id = :id
RETURNING id, website_id, origin, wildcard, enabled, created_at
