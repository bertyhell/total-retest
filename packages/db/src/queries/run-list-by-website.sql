SELECT id, trigger, target_url, commit_sha, status,
       total_flows, passed, failed, errored, new_baselines,
       queued_at, started_at, finished_at
FROM test_runs WHERE website_id = :websiteId ORDER BY queued_at DESC
