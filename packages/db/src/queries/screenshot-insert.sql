INSERT INTO screenshots (result_id, step_index, kind, path, width, height,
                        sha256, diff_pixels, diff_ratio)
VALUES (:resultId, :stepIndex, :kind, :path, :width, :height, :sha256, :diffPixels, :diffRatio)
ON CONFLICT (result_id, step_index, kind) DO UPDATE SET
  path = EXCLUDED.path, width = EXCLUDED.width, height = EXCLUDED.height,
  sha256 = EXCLUDED.sha256, diff_pixels = EXCLUDED.diff_pixels, diff_ratio = EXCLUDED.diff_ratio
RETURNING id, result_id, step_index, kind, path, sha256
