INSERT INTO rrweb_chunks (session_id, chunk_index, events, event_count, byte_length)
VALUES (:sessionId, :chunkIndex, :events, :eventCount, :byteLength)
ON CONFLICT (session_id, chunk_index) DO UPDATE SET
  events = EXCLUDED.events, event_count = EXCLUDED.event_count, byte_length = EXCLUDED.byte_length
RETURNING session_id, chunk_index
