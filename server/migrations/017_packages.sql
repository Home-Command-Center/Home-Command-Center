-- Packages are ordinary items, so sharing, versions and exports already apply.
ALTER TABLE resources DROP CONSTRAINT resources_kind_check;
ALTER TABLE resources ADD CONSTRAINT resources_kind_check
  CHECK (kind IN ('event','routine','chore','meal','list','note','reward','reminder','goal','package'));
