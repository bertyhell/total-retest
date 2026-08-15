SELECT id, status, failed, errored, finished_at
FROM test_runs
WHERE website_id = :websiteId AND status = 'completed' AND id <> :excludeRunId
ORDER BY finished_at DESC
