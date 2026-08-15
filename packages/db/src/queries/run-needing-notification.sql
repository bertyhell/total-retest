SELECT r.id, r.website_id, r.status, r.passed, r.failed, r.errored, r.finished_at
FROM test_runs r
WHERE r.status IN ('completed', 'failed')
  AND r.finished_at IS NOT NULL
  AND r.finished_at > now() - make_interval(secs => :lookbackSeconds)
  AND NOT EXISTS (
    SELECT 1 FROM notification_deliveries d WHERE d.run_id = r.id
  )
ORDER BY r.finished_at
