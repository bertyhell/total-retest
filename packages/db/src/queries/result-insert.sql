INSERT INTO test_results (run_id, flow_id, status, step_count, failed_steps,
                          max_diff_ratio, duration_ms, error, step_outcomes, network_misses)
VALUES (:runId, :flowId, :status, :stepCount, :failedSteps,
        :maxDiffRatio, :durationMs, :error, :stepOutcomes, :networkMisses)
ON CONFLICT (run_id, flow_id) DO UPDATE SET
  status = EXCLUDED.status, step_count = EXCLUDED.step_count,
  failed_steps = EXCLUDED.failed_steps, max_diff_ratio = EXCLUDED.max_diff_ratio,
  duration_ms = EXCLUDED.duration_ms, error = EXCLUDED.error,
  step_outcomes = EXCLUDED.step_outcomes, network_misses = EXCLUDED.network_misses
RETURNING id, run_id, flow_id, status
