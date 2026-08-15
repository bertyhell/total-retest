SELECT b.id, b.step_index, b.screenshot_id, b.approved_by, b.approved_at, b.note,
       s.path, s.width, s.height, s.sha256
FROM baselines b JOIN screenshots s ON s.id = b.screenshot_id
WHERE b.flow_id = :flowId AND b.superseded_at IS NULL
ORDER BY b.step_index
