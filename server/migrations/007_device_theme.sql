-- Device appearance belongs to its session, independently of layout or household defaults.
ALTER TABLE sessions ADD COLUMN device_theme text CHECK (device_theme IN (
  'cream-forest', 'sunset-coral', 'frost-sapphire',
  'midnight-emerald', 'ink-bone', 'plum-peach'
));
