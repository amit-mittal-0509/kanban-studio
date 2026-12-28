param([Parameter(Mandatory = $true)][string]$BackupFile)
$ErrorActionPreference = "Stop"
if (-not (Test-Path -PathType Leaf $BackupFile)) { throw "Usage: restore-windows.ps1 backups\<file>.sqlite3" }
$backupPath = (Resolve-Path $BackupFile).Path

# Keep a copy of the current data first, so a restore can be undone.
& (Join-Path $PSScriptRoot "backup-windows.ps1")
docker cp $backupPath pm-app:/tmp/restore.sqlite3
if ($LASTEXITCODE -ne 0) { throw "Copying the backup into the container failed." }
docker exec pm-app python -m app.backup restore /tmp/restore.sqlite3
if ($LASTEXITCODE -ne 0) { throw "Restore failed; the current data is unchanged." }
docker exec pm-app rm /tmp/restore.sqlite3
Write-Output "Restored $backupPath. Reload the app in the browser; you may need to sign in again."
