UPDATE flows
SET name = :name, description = :description, tags = :tags,
    mask_selectors = :maskSelectors, ai_generated = false, updated_at = now()
WHERE id = :id
RETURNING id, name, description, tags, mask_selectors, ai_generated, updated_at
