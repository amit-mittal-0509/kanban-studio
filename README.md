# Kanban Studio

## Run

Start Docker Desktop or the Docker Engine. On macOS or Linux run `sh scripts/start-mac.sh` or `sh scripts/start-linux.sh`; on Windows run `powershell -ExecutionPolicy Bypass -File scripts/start-windows.ps1`. The app is served at <http://localhost:8000>. Stop it with the matching `stop` script.

Create an account on the sign-in page (username and password), or use the demo account `user` / `password`. Passwords are stored as a salted scrypt hash and sessions are stored on the server, so logging out ends the session everywhere. Five failed sign-ins for a username within five minutes are refused with HTTP 429 until the window passes. Set `COOKIE_SECURE=true` in `.env` if the app is served over HTTPS.

Each account gets its own workspace (an organization). Create more organizations and boards from the sidebar; admins add other signed-up users under Members as admin, member (edits boards and comments), or viewer (read only). Optional: Google sign-in for allowlisted emails. See [docs/googleClientSetup.md](docs/googleClientSetup.md) for the Google Cloud and `.env` setup. Open the app on `http://localhost:8000` (not `127.0.0.1`) when using it.

Board data is stored in the SQLite database at `/app/data/pm.sqlite3` inside the `pm-data` Docker volume.

## Backup and restore

With the app running, `sh scripts/backup-mac.sh` (or `backup-linux.sh`, or `powershell -ExecutionPolicy Bypass -File scripts/backup-windows.ps1`) writes a consistent snapshot of the database to `backups/pm-<date>-<time>.sqlite3`. Restore one with `sh scripts/restore-mac.sh backups/<file>.sqlite3` (or `restore-linux.sh`, or `powershell -ExecutionPolicy Bypass -File scripts/restore-windows.ps1 -BackupFile backups/<file>.sqlite3`). A restore first backs up the current data, checks the file, replaces the database, and applies any newer migrations; it brings back boards, accounts, and the activity log. Reload the browser afterwards and sign in again if asked. Backups contain password hashes and sessions, so keep them private; `backups/` is git-ignored.

## Operations

`GET /api/health` returns `{"status": "ok"}` when the database is reachable; the container's Docker health check uses it. The app logs one JSON line per request (method, path without query string, status, duration, user id) to the container log (`docker logs pm-app`). Responses carry a Content-Security-Policy and other security headers. AI requests are limited to 10 per user per minute (HTTP 429 beyond that). `.github/workflows/ci.yml` builds the image, runs all tests, and audits dependencies on GitHub.

## Example API

`GET /api/hello` returns a JSON hello response.

After signing in, `POST /api/ai/connectivity` sends a small `2 + 2` request to OpenRouter and returns the model answer. The AI assistant sidebar can answer board questions and propose board changes; proposed changes are saved only after confirmation. The API key is read only by the backend from `OPENROUTER_API_KEY` in `.env`. See [docs/AI.md](docs/AI.md) for the chat contract.
