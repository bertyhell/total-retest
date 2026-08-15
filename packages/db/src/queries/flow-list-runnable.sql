SELECT id, website_id, session_id, name, step_start, step_end, mask_selectors
FROM flows WHERE website_id = :websiteId AND status = 'active' ORDER BY created_at
