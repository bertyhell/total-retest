SELECT id, website_id, name, kind, url_encrypted, url_preview, events,
       min_failures, enabled, created_at
FROM notification_channels WHERE id = :id
