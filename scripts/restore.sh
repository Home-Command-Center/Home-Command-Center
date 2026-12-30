#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "${RESTORE_CONFIRM:-}" != "replace-household-database" ] || [ "$#" -ne 1 ]; then
  printf '%s\n' 'Restoring replaces household data. First take a backup, then run:' 'RESTORE_CONFIRM=replace-household-database ./scripts/restore.sh backups/household-TIMESTAMP.dump'
  exit 1
fi
test -f "$1"
docker compose stop app
if ! docker compose exec -T db pg_restore --single-transaction --clean --if-exists -U home -d home < "$1"; then
  docker compose start app
  printf '%s\n' 'Restore failed and was rolled back; the existing database was kept.' >&2
  exit 1
fi
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U home -d home < scripts/invalidate-restored-auth.sql
docker compose start app
printf '%s\n' 'Database restored. All sessions were signed out.'
