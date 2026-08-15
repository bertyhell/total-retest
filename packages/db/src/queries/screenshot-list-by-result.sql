SELECT id, step_index, kind, path, width, height, sha256, diff_pixels, diff_ratio
FROM screenshots WHERE result_id = :resultId ORDER BY step_index, kind
