#!/bin/sh
set -eu
docker rm -f pm-app >/dev/null 2>&1 || true
printf '%s\n' 'Project Management MVP is stopped.'
