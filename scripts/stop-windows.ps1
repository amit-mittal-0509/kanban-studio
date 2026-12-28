$ErrorActionPreference = "Stop"
docker rm -f pm-app 2>$null | Out-Null
Write-Output "Project Management MVP is stopped."
