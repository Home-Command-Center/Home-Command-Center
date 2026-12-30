CREATE TABLE member_avatars (
 member_id uuid PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 source text NOT NULL CHECK(source IN ('gravatar','upload','illustration')),
 image bytea, checked_at timestamptz NOT NULL DEFAULT now()
);
