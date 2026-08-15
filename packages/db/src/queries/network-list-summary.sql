SELECT seq, ts_offset_ms, method, url, status, duration_ms, failed
FROM network_records WHERE session_id = :sessionId ORDER BY seq
