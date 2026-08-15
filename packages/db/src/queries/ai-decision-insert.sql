INSERT INTO ai_decisions (session_id, outcome, top_similarity, candidates,
                          model, prompt_version, latency_ms, raw_response, error)
VALUES (:sessionId, :outcome, :topSimilarity, :candidates,
        :model, :promptVersion, :latencyMs, :rawResponse, :error)
RETURNING id, session_id, outcome, created_at
