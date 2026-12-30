CREATE TABLE IF NOT EXISTS household (
 id integer PRIMARY KEY CHECK (id=1), name text NOT NULL,
 settings jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS members (
 id uuid PRIMARY KEY, name text NOT NULL, email text UNIQUE,
 role text NOT NULL CHECK (role IN ('admin','adult','child')),
 password_hash text, pin_hash text, color text NOT NULL DEFAULT '#7886ff',
 preferences jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash text PRIMARY KEY, member_id uuid REFERENCES members(id) ON DELETE CASCADE,
 kind text NOT NULL DEFAULT 'personal' CHECK (kind IN ('personal','display','pin')),
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invitations (
 token_hash text PRIMARY KEY, role text NOT NULL CHECK (role IN ('adult','child')),
 created_by uuid NOT NULL REFERENCES members(id), expires_at timestamptz NOT NULL,
 used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS resources (
 id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('event','routine','chore','meal','list','note','reward','reminder')),
 owner_id uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 visibility text NOT NULL CHECK (visibility IN ('private','household')),
 data jsonb NOT NULL, version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resources_owner ON resources(owner_id, kind);
CREATE TABLE IF NOT EXISTS completions (
 id uuid PRIMARY KEY, resource_id uuid NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
 member_id uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 period text NOT NULL, stars integer NOT NULL CHECK (stars BETWEEN 0 AND 100),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(resource_id,member_id,period)
);
CREATE TABLE IF NOT EXISTS redemptions (
 id uuid PRIMARY KEY, reward_id uuid NOT NULL REFERENCES resources(id),
 member_id uuid NOT NULL REFERENCES members(id), cost integer NOT NULL CHECK(cost>0),
 title text NOT NULL, fulfilled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vaults (
 member_id uuid PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 envelope jsonb NOT NULL, version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE resources ADD COLUMN IF NOT EXISTS archived_at timestamptz;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='sessions'::regclass AND conname='sessions_kind_check' AND pg_get_constraintdef(oid) NOT LIKE '%pin%') THEN
  ALTER TABLE sessions DROP CONSTRAINT sessions_kind_check;
  ALTER TABLE sessions ADD CONSTRAINT sessions_kind_check CHECK (kind IN ('personal','display','pin'));
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS calendar_connections (
 id uuid PRIMARY KEY, member_id uuid NOT NULL REFERENCES members(id),
 provider text NOT NULL CHECK(provider IN ('google','microsoft','caldav')),
 secret jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(member_id,provider)
);
CREATE TABLE IF NOT EXISTS oauth_states (
 state_hash text PRIMARY KEY, member_id uuid REFERENCES members(id),
 provider text NOT NULL, purpose text NOT NULL, verifier text NOT NULL,
 expires_at timestamptz NOT NULL, session_hash text
);
CREATE TABLE IF NOT EXISTS connected_calendars (
 id uuid PRIMARY KEY, connection_id uuid NOT NULL REFERENCES calendar_connections(id) ON DELETE CASCADE,
 member_id uuid NOT NULL REFERENCES members(id), remote_id text NOT NULL,
 name text NOT NULL, writable boolean NOT NULL, visibility text NOT NULL DEFAULT 'private',
 household_writes boolean NOT NULL DEFAULT false, events jsonb NOT NULL DEFAULT '[]',
 synced_at timestamptz, error text, UNIQUE(connection_id,remote_id)
);
CREATE TABLE IF NOT EXISTS calendar_deliveries (
 resource_id uuid NOT NULL REFERENCES resources(id), calendar_id uuid NOT NULL REFERENCES connected_calendars(id) ON DELETE CASCADE,
 remote_id text, version integer NOT NULL DEFAULT 0, error text, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(resource_id,calendar_id)
);

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='calendar_connections'::regclass AND conname='calendar_connections_provider_check' AND pg_get_constraintdef(oid) NOT LIKE '%caldav%') THEN
  ALTER TABLE calendar_connections DROP CONSTRAINT calendar_connections_provider_check;
  ALTER TABLE calendar_connections ADD CONSTRAINT calendar_connections_provider_check CHECK (provider IN ('google','microsoft','caldav'));
 END IF;
END $$;
ALTER TABLE calendar_deliveries ADD COLUMN IF NOT EXISTS remote_etag text;
CREATE TABLE IF NOT EXISTS routine_progress (
 resource_id uuid NOT NULL REFERENCES resources(id), member_id uuid NOT NULL REFERENCES members(id),
 period text NOT NULL, steps integer[] NOT NULL DEFAULT '{}', updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(resource_id,member_id,period)
);
