-- School achievements: goals are resources; results and photos stay private.
ALTER TABLE resources DROP CONSTRAINT resources_kind_check;
ALTER TABLE resources ADD CONSTRAINT resources_kind_check
  CHECK (kind IN ('event','routine','chore','meal','list','note','reward','reminder','goal'));
CREATE TABLE achievement_results (
  id uuid PRIMARY KEY,
  goal_id uuid NOT NULL REFERENCES resources(id),
  member_id uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  added_by uuid REFERENCES members(id) ON DELETE SET NULL,
  mark jsonb NOT NULL,
  corrected_mark jsonb,
  -- What the goal asked for and offered when the result was first sent.
  needed jsonb NOT NULL,
  stars integer NOT NULL CHECK (stars BETWEEN 1 AND 100),
  counts text NOT NULL CHECK (counts IN ('once','every')),
  tested_on date NOT NULL,
  note text NOT NULL DEFAULT '',
  review_note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting','returned','approved','withdrawn')),
  reviewed_by uuid REFERENCES members(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);
CREATE INDEX achievement_results_recent
  ON achievement_results ((status='waiting') DESC, created_at DESC, id DESC);
CREATE INDEX achievement_results_member
  ON achievement_results (member_id, created_at DESC, id DESC);
CREATE TABLE achievement_photos (
  result_id uuid PRIMARY KEY REFERENCES achievement_results(id) ON DELETE CASCADE,
  image bytea NOT NULL
);
