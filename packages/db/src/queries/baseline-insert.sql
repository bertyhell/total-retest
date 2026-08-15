INSERT INTO baselines (flow_id, step_index, screenshot_id, run_id, approved_by, note)
VALUES (:flowId, :stepIndex, :screenshotId, :runId, :approvedBy, :note)
RETURNING id, flow_id, step_index, screenshot_id, approved_at
