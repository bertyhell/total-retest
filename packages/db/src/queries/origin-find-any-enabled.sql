SELECT o.website_id, o.origin, o.wildcard, o.enabled
FROM allowed_origins o
WHERE o.enabled = true AND (
  o.origin = :origin
  OR (o.wildcard = true AND :origin LIKE replace(o.origin, '://*.', '://%.'))
)
