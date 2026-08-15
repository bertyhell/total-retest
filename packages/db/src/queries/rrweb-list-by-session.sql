SELECT chunk_index, events, event_count, byte_length
FROM rrweb_chunks WHERE session_id = :sessionId ORDER BY chunk_index
