#!/bin/sh
set -eu

project_root="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$project_root"

name="pm-$(date +%Y%m%d-%H%M%S).sqlite3"
mkdir -p backups
docker exec pm-app python -m app.backup backup "/tmp/$name"
docker cp "pm-app:/tmp/$name" "backups/$name"
docker exec pm-app rm "/tmp/$name"
printf 'Backup written to %s\n' "$project_root/backups/$name"
