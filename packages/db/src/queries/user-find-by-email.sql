SELECT id, email, password_hash, name, role, created_at
FROM users
WHERE lower(email) = lower(:email)
