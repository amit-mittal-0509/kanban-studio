# Project Management MVP

## Run

Start Docker Desktop or the Docker Engine. On macOS or Linux run `sh scripts/start-mac.sh` or `sh scripts/start-linux.sh`; on Windows run `powershell -ExecutionPolicy Bypass -File scripts/start-windows.ps1`. The app is served at <http://localhost:8000>. Stop it with the matching `stop` script.

Sign in with `user` / `password`. The password is stored as a salted scrypt hash and sessions are stored on the server, so logging out ends the session everywhere. Five failed sign-ins for a username within five minutes are refused with HTTP 429 until the window passes. Set `COOKIE_SECURE=true` in `.env` if the app is served over HTTPS.

Optional: Google sign-in for allowlisted emails, with one board per Google account. See [docs/googleClientSetup.md](docs/googleClientSetup.md) for the Google Cloud and `.env` setup. Open the app on `http://localhost:8000` (not `127.0.0.1`) when using it.

Board data is stored in the SQLite database at `/app/data/pm.sqlite3` inside the `pm-data` Docker volume.

## Example API

`GET /api/hello` returns a JSON hello response.

After signing in, `POST /api/ai/connectivity` sends a small `2 + 2` request to OpenRouter and returns the model answer. The AI assistant sidebar can answer board questions and propose board changes; proposed changes are saved only after confirmation. The API key is read only by the backend from `OPENROUTER_API_KEY` in `.env`. See [docs/AI.md](docs/AI.md) for the chat contract.
