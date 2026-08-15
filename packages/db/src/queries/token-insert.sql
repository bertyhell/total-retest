INSERT INTO api_tokens (user_id, label, prefix, token_hash, expires_at)
VALUES (:userId, :label, :prefix, :tokenHash, :expiresAt)
RETURNING id, label, prefix, expires_at, created_at
