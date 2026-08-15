SELECT id, website_id, trigger, target_url, commit_sha, status,
       total_flows, passed, failed, errored, new_baselines,
       created_by, queued_at, started_at, finished_at, error
FROM test_runs WHERE id = :id
