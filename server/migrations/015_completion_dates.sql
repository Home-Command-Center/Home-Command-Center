-- The household date each completion was for. The period alone cannot say it: a
-- weekly task is kept under its Monday and a one-time task under 'once'. With
-- the date, changing a schedule can never award the same day twice.
ALTER TABLE completions ADD COLUMN local_date text;
-- Earlier rows get the best date known. Where that is unclear, or two rows
-- claim the same day, the date stays empty and the row is otherwise untouched.
WITH zone AS (
  SELECT COALESCE((SELECT z.name FROM household h JOIN pg_timezone_names z
    ON lower(z.name)=lower(h.settings->>'timezone') LIMIT 1),'UTC') AS name
), dated AS (
  SELECT c.id,c.resource_id,c.member_id,c.period,c.created_at,
    r.data->>'repeat' AS repeat,
    to_char(c.created_at AT TIME ZONE zone.name,'YYYY-MM-DD') AS made
  FROM completions c JOIN resources r ON r.id=c.resource_id CROSS JOIN zone
  WHERE r.kind IN ('chore','routine')
), known AS (
  SELECT id,resource_id,member_id,created_at,CASE
    WHEN period='once' THEN made
    WHEN period !~ '^\d{4}-\d{2}-\d{2}$' THEN NULL
    WHEN repeat='weekly' THEN
      CASE WHEN made::date-period::date BETWEEN 0 AND 6 THEN made END
    ELSE period END AS day
  FROM dated
), chosen AS (
  SELECT DISTINCT ON (resource_id,member_id,day) id,day FROM known
  WHERE day IS NOT NULL ORDER BY resource_id,member_id,day,created_at,id
)
UPDATE completions c SET local_date=chosen.day FROM chosen WHERE chosen.id=c.id;
CREATE UNIQUE INDEX completions_one_per_day ON completions(resource_id,member_id,local_date);
