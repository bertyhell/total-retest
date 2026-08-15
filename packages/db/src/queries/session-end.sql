UPDATE sessions
SET status = :status, ended_at = now(), end_reason = :endReason, custom_values = :customValues
WHERE id = :id
RETURNING id, website_id, step_count
