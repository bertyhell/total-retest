SELECT id, run_id, event, status, attempts, error, created_at, sent_at
FROM notification_deliveries WHERE channel_id = :channelId ORDER BY created_at DESC
