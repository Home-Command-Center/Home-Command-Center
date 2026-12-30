-- Where the first-run wizard is. Never holds the setup token or a password.
CREATE TABLE setup_state (
 id integer PRIMARY KEY CHECK(id=1),
 step text NOT NULL,
 data jsonb NOT NULL DEFAULT '{}',
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE backup_settings (
 id integer PRIMARY KEY CHECK(id=1),
 instance uuid NOT NULL DEFAULT gen_random_uuid(),
 frequency text NOT NULL DEFAULT 'off' CHECK(frequency IN ('off','daily','weekly')),
 hour integer NOT NULL DEFAULT 3 CHECK(hour BETWEEN 0 AND 23),
 weekday integer NOT NULL DEFAULT 0 CHECK(weekday BETWEEN 0 AND 6),
 keep integer NOT NULL DEFAULT 7 CHECK(keep BETWEEN 1 AND 90),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO backup_settings(id) VALUES(1);
-- Finished attempts only, so a restored copy never looks like it is mid-backup.
CREATE TABLE backup_runs (
 id uuid PRIMARY KEY,
 trigger text NOT NULL CHECK(trigger IN ('schedule','manual')),
 slot text,
 ok boolean NOT NULL,
 file text,
 size bigint,
 error text,
 started_at timestamptz NOT NULL,
 finished_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX backup_runs_finished ON backup_runs(finished_at DESC);
