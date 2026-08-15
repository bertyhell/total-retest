SELECT id, name, status FROM flows
WHERE website_id = :websiteId AND signature_hash = :signatureHash AND status <> 'deprecated'
