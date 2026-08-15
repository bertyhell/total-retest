INSERT INTO sessions (website_id, client_session_id, label, environment, initial_state, ingest_ip)
VALUES (:websiteId, :clientSessionId, :label, :environment, :initialState, :ingestIp)
ON CONFLICT (website_id, client_session_id) DO UPDATE SET label = EXCLUDED.label
RETURNING id, website_id, status, started_at
