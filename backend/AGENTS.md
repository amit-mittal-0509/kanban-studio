# Backend Guide

- `app/main.py` creates the FastAPI app, defines the API routes, and maps domain errors to HTTP errors.
- `app/auth.py` verifies credentials against the database, throttles failed logins, creates and revokes server-side sessions, and provides the `require_user` dependency.
- `app/passwords.py` hashes and verifies passwords with salted scrypt.
- `app/google_auth.py` runs the Google OpenID Connect flow (state, nonce, PKCE, token exchange, ID token signature and claim checks with PyJWT, email allowlist). All Google HTTP goes through `http_transport`, which tests replace with a mock. Setup: `docs/googleClientSetup.md`.
- `app/board.py` defines the board API models and validates board structure (ids, positions, references).
- `app/database.py` runs the ordered `MIGRATIONS`, seeds the default user and board, reads or replaces the signed-in user's board, and records each change of a save in the append-only `board_events` table (see `docs/DATABASE.md`). Schema changes append a migration.
- `app/middleware.py` adds the security headers (the CSP allows the static export's inline scripts by SHA-256 hash, computed at startup) and logs one JSON line per request without query strings, bodies, or cookies.
- `app/rate_limit.py` limits OpenRouter calls per user in memory.
- `app/backup.py` backs up and restores the database with SQLite's online backup API (`python -m app.backup backup|restore <file>`), used by the `scripts/backup-*` and `scripts/restore-*` scripts.
- `app/ai_client.py` sends backend-only requests to OpenRouter using `OPENROUTER_API_KEY`.
- `app/ai_proposals.py` builds the chat prompt, parses model output, and validates ordered board operations without persisting them.
- `app/static/` receives the Next.js static export in the Docker build.
- `tests/` contains backend tests; run them with `uv run python -m unittest discover -s tests` from `backend/`. `tests/helpers.py` provides `AppTestCase` (temporary database, app startup, cheap password hashing, `sign_in`). Tests patch `app.main.complete` and `app.ai_proposals.complete`.
- `pyproject.toml` declares Python dependencies; use `uv` for dependency management and Docker installs.
- Run the development API from `backend/` with `uv run uvicorn app.main:app --reload`.
- Follow the project root `AGENTS.md` for product and implementation decisions.
