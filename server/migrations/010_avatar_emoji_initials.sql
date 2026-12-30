-- Members may use an emoji or their initials on their colour as a picture (M4-7).
ALTER TABLE member_avatars DROP CONSTRAINT IF EXISTS member_avatars_source_check;
ALTER TABLE member_avatars ADD CONSTRAINT member_avatars_source_check
  CHECK (source IN ('gravatar', 'upload', 'illustration', 'emoji', 'initials'));
ALTER TABLE member_avatars ADD COLUMN IF NOT EXISTS emoji text;
