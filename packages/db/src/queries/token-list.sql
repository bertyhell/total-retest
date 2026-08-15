SELECT id, label, prefix, last_used_at, expires_at, created_at
FROM api_tokens WHERE user_id = :userId ORDER BY created_at DESC
