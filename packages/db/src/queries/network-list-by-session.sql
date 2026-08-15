SELECT seq, ts_offset_ms, method, url, normalized_url, path_key, ordinal,
       status, status_text, request_headers, response_headers,
       request_body, request_body_truncated, request_body_bytes,
       response_body, response_body_truncated, response_body_bytes,
       duration_ms, initiator_type, failed
FROM network_records WHERE session_id = :sessionId ORDER BY seq
