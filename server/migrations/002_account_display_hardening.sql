ALTER TABLE members ADD COLUMN disabled_at timestamptz;
ALTER TABLE sessions ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE sessions ADD CONSTRAINT sessions_id_unique UNIQUE(id);
ALTER TABLE sessions ADD COLUMN parent_display_hash text REFERENCES sessions(token_hash) ON DELETE CASCADE;
ALTER TABLE sessions ADD COLUMN created_by uuid REFERENCES members(id);
ALTER TABLE sessions ADD COLUMN elevated_until timestamptz;
CREATE TABLE pin_attempts (
 member_id uuid PRIMARY KEY REFERENCES members(id), failure_count integer NOT NULL DEFAULT 0,
 blocked_until timestamptz, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE installation_setup (
 id integer PRIMARY KEY CHECK(id=1), token_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_member ON sessions(member_id);
CREATE INDEX sessions_parent_display ON sessions(parent_display_hash);

-- Existing PIN sessions have no surviving display parent and cannot safely be upgraded.
DELETE FROM sessions WHERE kind='pin';
ALTER TABLE oauth_states ADD COLUMN display_hash text REFERENCES sessions(token_hash) ON DELETE CASCADE;
