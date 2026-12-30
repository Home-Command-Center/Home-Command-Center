#!/bin/sh
set -eu
if [ "$#" -ne 1 ]; then
  printf '%s\n' 'Usage: ./scripts/export-secrets.sh /secure/path/deployment-secrets.json' 'Choose protected storage separate from database backups.' >&2
  exit 1
fi
# Resolve the destination before changing to the Compose project directory.
case "$1" in
  /*) archive="$1" ;;
  *) archive="$(pwd)/$1" ;;
esac
cd "$(dirname "$0")/.."
umask 077
if [ -e "$archive" ] || [ -L "$archive" ]; then
  printf '%s\n' 'Destination already exists; no credentials were overwritten.' >&2
  exit 1
fi
temporary=$(mktemp "$archive.tmp.XXXXXX")
trap 'rm -f "$temporary"' EXIT HUP INT TERM
docker compose run --rm --no-deps -T secrets-init --export > "$temporary"
# Link rather than overwrite if another process created the destination meanwhile.
ln "$temporary" "$archive"
printf 'Deployment secrets saved: %s\nProtect this archive separately from database backups.\n' "$archive"
