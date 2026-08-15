UPDATE test_runs SET status = 'cancelled', finished_at = now()
WHERE id = :id AND status IN ('queued', 'running')
RETURNING id, status
