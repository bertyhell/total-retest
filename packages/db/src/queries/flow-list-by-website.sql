SELECT id, website_id, session_id, name, description, ai_generated, status, tags,
       step_start, step_end, mask_selectors, signature, signature_hash,
       deprecated_at, deprecated_by, deprecation_reason, created_at, updated_at
FROM flows WHERE website_id = :websiteId ORDER BY created_at DESC
