SELECT id, label, status, environment, step_count, network_count, rrweb_event_count,
       started_at, ended_at, triaged_at
FROM sessions WHERE website_id = :websiteId ORDER BY started_at DESC
