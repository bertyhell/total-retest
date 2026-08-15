SELECT id, name, kind, url_encrypted, events, min_failures
FROM notification_channels
WHERE website_id = :websiteId AND enabled = true AND :event = ANY(events)
