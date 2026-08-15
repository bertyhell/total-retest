INSERT INTO notification_channels (website_id, name, kind, url_encrypted, url_preview,
                                   events, min_failures, enabled)
VALUES (:websiteId, :name, :kind, :urlEncrypted, :urlPreview, :events, :minFailures, :enabled)
RETURNING id, website_id, name, kind, url_preview, events, min_failures, enabled, created_at
