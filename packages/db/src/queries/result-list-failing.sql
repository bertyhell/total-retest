SELECT r.id, r.flow_id, r.status, r.failed_steps, f.name AS flow_name
FROM test_results r JOIN flows f ON f.id = r.flow_id
WHERE r.run_id = :runId AND r.status IN ('failed', 'error')
ORDER BY f.name
