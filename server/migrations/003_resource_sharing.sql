ALTER TABLE resources ADD COLUMN shares jsonb NOT NULL DEFAULT '{}';
ALTER TABLE resources ADD CONSTRAINT resources_shares_object CHECK (jsonb_typeof(shares)='object');
