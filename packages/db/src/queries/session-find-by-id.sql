SELECT id, website_id, client_session_id, label, status, environment, initial_state,
       custom_values, step_count, network_count, rrweb_event_count,
       started_at, ended_at, end_reason, triaged_at
FROM sessions WHERE id = :id
