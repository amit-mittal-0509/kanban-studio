$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

docker rm -f pm-app 2>$null | Out-Null
docker build -t pm-app:local .
if ($LASTEXITCODE -ne 0) { throw "Docker image build failed." }
docker run -d --name pm-app -p 8000:8000 --env-file .env -v pm-data:/app/data pm-app:local
if ($LASTEXITCODE -ne 0) { throw "Docker container start failed." }
Write-Output "Project Management MVP is running at http://localhost:8000"
