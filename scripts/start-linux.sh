#!/bin/sh
set -eu

project_root="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$project_root"

docker rm -f pm-app >/dev/null 2>&1 || true
docker build -t pm-app:local .
docker run -d --name pm-app -p 8000:8000 --env-file .env -v pm-data:/app/data pm-app:local
printf '%s\n' 'Project Management MVP is running at http://localhost:8000'
