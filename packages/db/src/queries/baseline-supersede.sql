UPDATE baselines SET superseded_at = now(), superseded_by = :supersededBy
WHERE flow_id = :flowId AND step_index = :stepIndex AND superseded_at IS NULL
RETURNING id
