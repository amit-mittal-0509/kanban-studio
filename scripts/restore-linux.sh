#!/bin/sh
set -eu

if [ "$#" -ne 1 ] || [ ! -f "$1" ]; then
  printf 'Usage: sh %s backups/<file>.sqlite3\n' "$0" >&2
  exit 1
fi
backup_file="$(CDPATH= cd -- "$(dirname -- "$1")" && pwd)/$(basename -- "$1")"
script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"

# Keep a copy of the current data first, so a restore can be undone.
sh "$script_dir/backup-linux.sh"
docker cp "$backup_file" pm-app:/tmp/restore.sqlite3
docker exec pm-app python -m app.backup restore /tmp/restore.sqlite3
docker exec pm-app rm /tmp/restore.sqlite3
printf 'Restored %s. Reload the app in the browser; you may need to sign in again.\n' "$backup_file"
