SELECT o.id, o.website_id, o.origin, o.wildcard, o.enabled
FROM allowed_origins o JOIN websites w ON w.id = o.website_id
WHERE w.project_key = :projectKey AND o.enabled = true
