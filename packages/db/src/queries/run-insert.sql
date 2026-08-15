INSERT INTO test_runs (website_id, trigger, target_url, commit_sha, total_flows, created_by)
VALUES (:websiteId, :trigger, :targetUrl, :commitSha, :totalFlows, :createdBy)
RETURNING id, website_id, trigger, target_url, commit_sha, status, total_flows, queued_at
