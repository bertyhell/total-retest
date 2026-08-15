SELECT b.id, b.screenshot_id, s.path, s.sha256
FROM baselines b JOIN screenshots s ON s.id = b.screenshot_id
WHERE b.flow_id = :flowId AND b.step_index = :stepIndex AND b.superseded_at IS NULL
