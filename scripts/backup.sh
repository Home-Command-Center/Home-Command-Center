#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups
backup_path="backups/household-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker compose exec -T db pg_dump -U home -d home -Fc > "$backup_path.tmp"
mv "$backup_path.tmp" "$backup_path"
printf 'Database backup saved: %s\n' "$backup_path"
