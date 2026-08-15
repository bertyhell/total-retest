SELECT r.id, r.flow_id, r.status, r.step_count, r.failed_steps,
       r.max_diff_ratio, r.duration_ms, r.error, r.network_misses,
       r.reviewed_by, r.reviewed_at, f.name AS flow_name, f.status AS flow_status
FROM test_results r JOIN flows f ON f.id = r.flow_id
WHERE r.run_id = :runId ORDER BY f.name
