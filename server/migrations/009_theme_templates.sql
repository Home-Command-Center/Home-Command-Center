-- Replace the built-in theme templates with the six chosen palettes.
-- Earlier ids on existing display sessions move to their closest new template.
ALTER TABLE sessions DROP CONSTRAINT IF EXISTS sessions_device_theme_check;
UPDATE sessions SET device_theme = CASE device_theme
  WHEN 'cream-forest' THEN 'earthy'
  WHEN 'frost-sapphire' THEN 'energetic'
  WHEN 'midnight-emerald' THEN 'futuristic'
  WHEN 'ink-bone' THEN 'industrial'
  WHEN 'plum-peach' THEN 'sunset-coral'
  ELSE device_theme
END
WHERE device_theme IS NOT NULL;
ALTER TABLE sessions ADD CONSTRAINT sessions_device_theme_check CHECK (device_theme IN (
  'earthy', 'sunset-coral', 'energetic',
  'futuristic', 'industrial', 'electric'
));
-- Unremembered wall sessions from before this release now last one visit at most.
UPDATE sessions SET expires_at = LEAST(expires_at, now() + interval '12 hours')
WHERE kind = 'display' AND NOT remember_display;
