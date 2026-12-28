$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$name = "pm-$(Get-Date -Format 'yyyyMMdd-HHmmss').sqlite3"
New-Item -ItemType Directory -Force backups | Out-Null
docker exec pm-app python -m app.backup backup "/tmp/$name"
if ($LASTEXITCODE -ne 0) { throw "Backup failed. Is pm-app running?" }
docker cp "pm-app:/tmp/$name" "backups/$name"
if ($LASTEXITCODE -ne 0) { throw "Copying the backup out of the container failed." }
docker exec pm-app rm "/tmp/$name"
Write-Output "Backup written to $(Join-Path $projectRoot "backups\$name")"
