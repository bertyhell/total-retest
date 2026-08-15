INSERT INTO notification_deliveries (channel_id, run_id, event, status, attempts, error, sent_at)
VALUES (:channelId, :runId, :event, :status, :attempts, :error,
        CASE WHEN :status = 'sent' THEN now() ELSE NULL END)
RETURNING id, channel_id, status, attempts, created_at, sent_at
