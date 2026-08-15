SELECT r.id, r.run_id, r.flow_id, r.status, r.step_count, r.failed_steps,
       r.max_diff_ratio, r.duration_ms, r.error, r.step_outcomes, r.network_misses,
       r.reviewed_by, r.reviewed_at, r.review_note, r.created_at,
       f.name AS flow_name, f.website_id, f.status AS flow_status,
       t.target_url, t.commit_sha
FROM test_results r
JOIN flows f ON f.id = r.flow_id
JOIN test_runs t ON t.id = r.run_id
WHERE r.id = :id
