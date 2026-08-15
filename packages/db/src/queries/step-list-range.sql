SELECT seq, ts_offset_ms, type, target, value, meta
FROM session_steps
WHERE session_id = :sessionId AND seq >= :seqStart AND seq < :seqEnd
ORDER BY seq
