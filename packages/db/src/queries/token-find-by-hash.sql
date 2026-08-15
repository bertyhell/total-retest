SELECT t.id, t.user_id, t.label, t.expires_at, u.email, u.role
FROM api_tokens t JOIN users u ON u.id = t.user_id
WHERE t.token_hash = :tokenHash
