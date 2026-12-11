BEGIN;
DELETE FROM sessions;
DELETE FROM oauth_states;
DO $$ BEGIN
  IF to_regclass('installation_setup') IS NOT NULL THEN
    EXECUTE 'DELETE FROM installation_setup';
  END IF;
END $$;
COMMIT;
