INSERT INTO flows (website_id, session_id, name, description, ai_generated, status, tags,
                   step_start, step_end, mask_selectors, signature, signature_hash)
VALUES (:websiteId, :sessionId, :name, :description, :aiGenerated, :status, :tags,
        :stepStart, :stepEnd, :maskSelectors, :signature, :signatureHash)
RETURNING id, website_id, session_id, name, description, ai_generated, status, tags,
          step_start, step_end, mask_selectors, signature, signature_hash, created_at, updated_at
