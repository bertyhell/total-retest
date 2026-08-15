UPDATE sessions SET status = :status WHERE id = :id RETURNING id
