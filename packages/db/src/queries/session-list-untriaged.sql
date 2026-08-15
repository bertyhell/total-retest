SELECT id, website_id, step_count, started_at
FROM sessions
WHERE website_id = :websiteId AND triaged_at IS NULL AND status = 'complete'
ORDER BY started_at
