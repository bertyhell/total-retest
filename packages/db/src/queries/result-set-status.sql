UPDATE test_results
SET status = :status, reviewed_by = :reviewedBy, reviewed_at = now(), review_note = :note
WHERE id = :id
RETURNING id, status, reviewed_by, reviewed_at, review_note
