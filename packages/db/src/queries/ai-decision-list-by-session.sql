SELECT id, outcome, top_similarity, candidates, model, prompt_version,
       latency_ms, raw_response, error, created_at
FROM ai_decisions WHERE session_id = :sessionId ORDER BY created_at DESC
