UPDATE notification_channels
SET name = :name, kind = :kind, url_encrypted = :urlEncrypted, url_preview = :urlPreview,
    events = :events, min_failures = :minFailures, enabled = :enabled, updated_at = now()
WHERE id = :id
RETURNING id, website_id, name, kind, url_preview, events, min_failures, enabled, created_at
