-- One saved recovery code a person. A used one stays so they are told about it.
CREATE TABLE recovery_codes (
  member_id uuid PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);
-- Links stay after use: they are the history the person can always look at.
CREATE TABLE reset_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES members(id),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  cancelled_at timestamptz,
  seen_at timestamptz
);
CREATE INDEX reset_links_member ON reset_links (member_id, created_at);
-- At most one link can still be open for a person.
CREATE UNIQUE INDEX reset_links_open ON reset_links (member_id)
  WHERE used_at IS NULL AND cancelled_at IS NULL;
-- Kept here, not in memory, so a restart does not clear the limits.
CREATE TABLE recovery_attempts (
  key_hash text PRIMARY KEY,
  count integer NOT NULL,
  until timestamptz NOT NULL
);
