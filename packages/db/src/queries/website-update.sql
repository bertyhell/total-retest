UPDATE websites
SET name = :name, base_url = :baseUrl, settings = :settings, updated_at = now()
WHERE id = :id
RETURNING id, name, base_url, project_key, settings, created_at, updated_at
