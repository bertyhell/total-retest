UPDATE flows
SET status = 'deprecated', deprecated_at = now(), deprecated_by = :deprecatedBy,
    deprecation_reason = :reason, updated_at = now()
WHERE id = :id
RETURNING id, status, deprecated_at, deprecated_by, deprecation_reason
