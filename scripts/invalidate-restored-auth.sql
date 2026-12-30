BEGIN;
DELETE FROM sessions;
DELETE FROM oauth_states;
DO $$ BEGIN
  IF to_regclass('installation_setup') IS NOT NULL THEN
    EXECUTE 'DELETE FROM installation_setup';
  END IF;
  IF to_regclass('reset_links') IS NOT NULL THEN
    EXECUTE 'UPDATE reset_links SET cancelled_at=now() WHERE used_at IS NULL AND cancelled_at IS NULL';
  END IF;
END $$;
COMMIT;
