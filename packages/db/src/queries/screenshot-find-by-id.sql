SELECT id, result_id, step_index, kind, path, width, height, sha256, diff_ratio
FROM screenshots WHERE id = :id
