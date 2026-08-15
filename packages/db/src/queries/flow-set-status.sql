UPDATE flows SET status = :status, updated_at = now()
WHERE id = :id AND status <> 'deprecated'
RETURNING id, status
