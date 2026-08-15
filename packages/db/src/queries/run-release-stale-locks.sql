UPDATE test_runs
SET status = 'queued', locked_by = NULL, locked_at = NULL
WHERE status = 'running' AND locked_at < now() - make_interval(secs => :staleSeconds)
RETURNING id
