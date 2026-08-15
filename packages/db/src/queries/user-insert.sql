INSERT INTO users (email, password_hash, name, role)
VALUES (:email, :passwordHash, :name, :role)
RETURNING id, email, name, role, created_at
