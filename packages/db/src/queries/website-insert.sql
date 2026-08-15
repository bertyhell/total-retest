INSERT INTO websites (name, base_url, project_key, settings)
VALUES (:name, :baseUrl, :projectKey, :settings)
RETURNING id, name, base_url, project_key, settings, created_at, updated_at
