-- Why someone was sent the protocol: as justerare ('reviewer'), as the
-- meeting's chair, who signs it too ('chair'), or both. Earlier rounds only
-- went to justerare.
ALTER TABLE protocol_reviews ADD COLUMN role TEXT NOT NULL DEFAULT 'reviewer'
  CHECK (role IN ('reviewer', 'chair', 'both'));
