ALTER TABLE sessions ADD COLUMN display_mode text NOT NULL DEFAULT 'board' CHECK(display_mode IN ('board','calendar'));
