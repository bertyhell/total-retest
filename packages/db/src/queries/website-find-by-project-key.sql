SELECT id, name, base_url, project_key, settings, created_at, updated_at
FROM websites WHERE project_key = :projectKey
