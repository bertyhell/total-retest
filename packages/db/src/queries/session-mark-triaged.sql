UPDATE sessions SET triaged_at = now() WHERE id = :id RETURNING id
