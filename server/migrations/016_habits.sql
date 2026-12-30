-- Personal habits: always one person's own, and private until they share one.
CREATE TABLE habits (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  suggested_by uuid REFERENCES members(id) ON DELETE SET NULL,
  title text NOT NULL,
  emoji text NOT NULL DEFAULT '',
  shared boolean NOT NULL DEFAULT false,
  status text NOT NULL
    CHECK (status IN ('suggested','active','paused','archived')),
  -- Empty until a suggestion is accepted, so nothing is tracked before that.
  started_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK ((status='suggested') = (started_on IS NULL)),
  CHECK (NOT (status='suggested' AND shared))
);
CREATE INDEX habits_owner ON habits (owner_id, created_at);
CREATE INDEX habits_shared ON habits (created_at) WHERE shared;
CREATE INDEX habits_waiting ON habits (suggested_by) WHERE status='suggested';
-- A new schedule is a new row, so earlier days keep the one they had.
CREATE TABLE habit_schedules (
  habit_id uuid NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  from_day date NOT NULL,
  schedule jsonb NOT NULL,
  PRIMARY KEY (habit_id, from_day)
);
-- The day in until_day is tracked again. It is empty while the pause lasts.
CREATE TABLE habit_pauses (
  habit_id uuid NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  from_day date NOT NULL,
  until_day date,
  PRIMARY KEY (habit_id, from_day),
  CHECK (until_day > from_day)
);
-- One row a day at most, whichever device checks in first.
CREATE TABLE habit_days (
  habit_id uuid NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  day date NOT NULL,
  state text NOT NULL CHECK (state IN ('done','skipped')),
  PRIMARY KEY (habit_id, day)
);
