UPDATE notification_deliveries
SET status = :status, attempts = :attempts, error = :error,
    sent_at = CASE WHEN :status = 'sent' THEN now() ELSE sent_at END
WHERE id = :id
RETURNING id, status, attempts
