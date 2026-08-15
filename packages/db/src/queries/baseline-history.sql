SELECT b.id, b.step_index, b.screenshot_id, b.run_id, b.approved_at, b.note,
       b.superseded_at, u.email AS approved_by_email, s.path
FROM baselines b
LEFT JOIN users u ON u.id = b.approved_by
JOIN screenshots s ON s.id = b.screenshot_id
WHERE b.flow_id = :flowId ORDER BY b.step_index, b.approved_at DESC
