UPDATE test_runs
SET status = :status, finished_at = now(), error = :error,
    passed = :passed, failed = :failed, errored = :errored, new_baselines = :newBaselines
WHERE id = :id
RETURNING id, website_id, status, passed, failed, errored, new_baselines
