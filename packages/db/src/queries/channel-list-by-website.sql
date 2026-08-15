SELECT id, website_id, name, kind, url_preview, events, min_failures, enabled, created_at
FROM notification_channels WHERE website_id = :websiteId ORDER BY name
