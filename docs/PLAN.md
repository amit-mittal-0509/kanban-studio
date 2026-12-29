# Project Management MVP Plan

## Decisions and constraints

- Build a local project management app with a Next.js frontend, FastAPI backend, SQLite database, and Docker packaging.
- Sign-in uses the MVP credentials `user` / `password`. The frontend provides the sign-in experience and the backend enforces authentication on protected API routes. This is an MVP credential check, not production-grade identity management.
- Each user has one board. The database schema supports multiple users.
- Start with a Jira-style Kanban workflow: Backlog, Selected for Development, In Progress, and Done. The user can add, rename, and delete columns. Confirm exact initial labels and deletion behavior during the Part 1 review.
- Users can create, edit, and drag cards between columns.
- AI calls use OpenRouter and `meta/muse-ember-1.1`; the API key comes from `OPENROUTER_API_KEY` in the root `.env` and is never sent to the browser.
- AI-proposed board changes require explicit user confirmation before being saved.
- Keep implementation and documentation simple. No emojis.

## Approval process

Each part has a review gate. The user has authorized completing Parts 9 and 10 without stopping for additional approval; report their results together after the full test pass. Earlier gates and the Part 5 schema approval were completed before this continuation.

## Part 1: Detailed plan and frontend guide

- [x] Expand and review this plan, including requirements, test commands, success criteria, and approval gates for Parts 1–10.
- [x] Inspect the existing frontend and add `frontend/AGENTS.md` describing its current structure, commands, and conventions.
- [x] Record the confirmed Jira-style default columns and empty-column deletion behavior.

Tests and checks: verify the guide matches the current source tree and package scripts; check the plan includes a gate, tests, and success criteria for every part.

Success criteria: the user can review the scope and frontend guide and approve or request changes before scaffolding starts.

Approval gate: user approves the plan and frontend guide.

## Part 2: Docker and backend scaffolding

- [x] Add a Docker build that installs Python dependencies with `uv` and packages the FastAPI app and example static HTML into one image. The Next.js static export is integrated in Part 3.
- [x] Add a minimal FastAPI app that serves a hello page at `/` and a health/example API endpoint.
- [x] Add start and stop scripts for macOS, Windows, and Linux. Scripts use the same Docker image/container naming.
- [x] Add concise run instructions and required environment configuration to the project README.

Tests and checks: Docker image built and started successfully. `GET /` returned the hello page with HTTP 200; `GET /api/hello` returned `Hello from FastAPI`. The Windows stop script removed the container. Both Windows scripts parsed successfully, and macOS/Linux shell scripts passed `bash -n`.

Success criteria: one local Docker container serves the example page and API, and the lifecycle scripts operate consistently.

Approval gate: user reviews the running scaffold, scripts, and check results.

## Part 3: Static frontend delivery

- [x] Configure Next.js for static export and make FastAPI serve its generated assets and page at `/`.
- [x] Preserve the current demo Kanban experience and ensure browser-side interactions work from the static build.
- [x] Add or adapt unit and browser integration tests for board rendering, adding cards, editing cards, and drag-and-drop movement.

Tests and checks: frontend lint passed; Vitest passed (7 tests); the Docker production build passed and generated the static export. In the running container, `GET /` returned the Kanban page (200), `GET /api/hello` returned `Hello from FastAPI`, and a generated CSS asset returned 200. Playwright passed all 4 tests against the container, including rendering, adding, editing, and moving a card.

Success criteria: the container serves the existing Kanban UI at `/` with the expected interactions and passing frontend checks.

Approval gate: user reviews the integrated static demo and test results before Part 4.

## Part 4: Sign-in experience

- [x] Show a sign-in screen before the board and accept only `user` / `password`.
- [x] Add backend login and session validation; protected `/api/me` requests require a valid signed session cookie.
- [x] Add logout that clears the frontend and backend session state.
- [x] Keep credentials and session signing secret out of client bundles; use `SESSION_SECRET` or the documented local-only default.

Tests and checks: Docker build passed 4 backend auth tests, 10 frontend unit tests, lint, and static build. Live API checks confirmed unauthenticated and invalid login return 401, valid login returns 200 with an HTTP-only cookie, `/api/me` identifies the user, and logout returns `/api/me` to 401. Playwright passed 5 tests against the production container, including failed sign-in, successful sign-in, reload persistence, logout, and board interactions.

Success criteria: users must sign in to see the board, and the backend rejects unauthenticated protected requests.

Approval gate: user reviews authentication behavior and test results.

## Part 5: Database model proposal

- [x] Define JSON schema and example data for users, one board per user, ordered columns, cards, and card placement/order.
- [x] Document SQLite storage, ID strategy, relationships, initialization, and migration approach in `docs/`.
- [x] Include constraints for deleting a column that contains cards and preserving card order.

Tests and checks: both JSON files parse, and `node docs/validate-kanban-example.mjs` passes field, ownership, card-reference, and position checks. Review that the model can represent the agreed UI and AI operations.

Success criteria: a clear, minimal schema proposal covers current features and future multiple-user support.

Approval gate: user approves the schema and database approach before backend persistence work.

## Part 6: Persistent backend API

- [x] Implement SQLite initialization and create the database/schema when it does not exist.
- [x] Add authenticated routes to read and update the user's board, columns, and cards.
- [x] Validate ownership and board structure; return clear HTTP errors for invalid operations.
- [x] Seed each new user's board with the approved Jira-style defaults.

Tests and checks: Docker build passed 8 backend API/auth tests, 10 frontend unit tests, lint, and static build. Live API checks passed for unauthorized access, default seeding, rename/add/update, ordering, invalid references, and rejecting nonempty-column deletion. The Docker volume retained board updates across container recreation. Playwright passed all 5 production-container UI tests.

Success criteria: API operations persist across server restarts and a user cannot read or alter another user's board.

Approval gate: user reviews the API behavior and backend test results.

## Part 7: Frontend and backend integration

- [x] Replace frontend-only board state with authenticated API reads and writes.
- [x] Persist card creation, editing, moving, and column add/rename/delete operations.
- [x] Show clear loading and request failure states without losing unsaved user input.

Tests and checks: Docker build passed frontend lint, 12 frontend unit tests, static build, and backend tests. The production container browser suite passed all 5 tests, covering sign-in, default columns, persisted card creation/edit/movement, and column rename/add/delete after reload. Test setup restores the board document that was present before each test.

Success criteria: the UI reflects the database-backed board and changes survive reloads.

Approval gate: user reviews the persistent board and test results.

## Part 8: OpenRouter connectivity

- [x] Add a backend-only OpenRouter client configured from `OPENROUTER_API_KEY` and model `meta/muse-ember-1.1`.
- [x] Add the authenticated `POST /api/ai/connectivity` check for a `2+2` prompt.
- [x] Handle missing credentials, network failures, non-success status, and invalid responses with useful backend errors; keep credentials out of the frontend.

Tests and checks: 17 backend tests passed, including mocked success, missing key, provider status error, malformed/empty response, network failure, and authenticated route behavior. Docker build passed frontend lint, 12 frontend unit tests, static build, and backend tests. Live authenticated request through the configured key returned `2 + 2 = 4`; the key was not printed or returned to the client.

Success criteria: the backend can make a real OpenRouter request and return the answer, with deterministic tests for failure paths. Met.

Approval gate: user reviews connectivity evidence and test results.

## Part 9: Structured AI board proposals

- [x] Define a structured response containing assistant text and an optional proposed board update.
- [x] Send the current board, the user's prompt, and bounded conversation history to the model from the backend.
- [x] Validate ordered proposed operations against the current board and return a proposal without persisting it.
- [x] Keep conversation history in the signed-in frontend session and bound requests to 12 messages.

Tests and checks: backend suite passed 23 tests, including valid proposal, normal answer, malformed output, unknown IDs, deleting a nonempty column, provider error, bounded history, and unchanged database. A live OpenRouter request returned one valid proposed operation; a before/after API comparison confirmed that the board stayed unchanged.

Success criteria: AI responses produce validated suggestions or a normal answer, and no board mutation occurs at this stage. Met.

Approval gate: user reviews the response schema, sample proposals, and test results.

## Part 10: AI chat sidebar and confirmation flow

- [x] Add a responsive chat sidebar with conversation history and message submission.
- [x] Display proposed board changes in a review state with explicit confirm and discard actions.
- [x] On confirmation, apply changes through the authenticated board API and synchronize from the response; discard leaves the board unchanged.
- [x] Add accessible labels and keyboard operation for the chat and proposal controls.

Tests and checks: frontend lint passed; 21 frontend unit tests and 23 backend tests passed. Docker build passed static export and TypeScript checks. All 9 production-container browser tests passed, including AI confirm/persistence, discard/no change, provider error, and save retry. Board test data was restored after each browser test.

Success criteria: users can chat about their board, inspect AI proposals, and only confirmed changes are persisted and shown on the board. Met.

Approval gate: user reviews the completed MVP and end-to-end results.

## Part 11: Refactor monolithic modules

- [x] Review the whole project (docs, backend, frontend, tests, Docker, scripts) and establish a baseline: 23 backend tests, 21 frontend unit tests, and lint passed.
- [x] Backend: split `main.py` into `auth.py` (credentials, session tokens, `require_user`), `board.py` (board API models and structural validation), and routes in `main.py`. Add `load_board` and `ai_http_error` helpers to remove repeated 404 and OpenRouter error mapping.
- [x] Backend: in `database.py`, extract default-board seeding and use the connection context manager for the `replace_board` transaction.
- [x] Backend: in `ai_proposals.py`, move the prompt to `INSTRUCTIONS`, add `_find` and `_count_in_column` helpers, and fix `move_card` dropping the moved card from the simulated board, with a regression test.
- [x] Frontend: move pure board updates into `lib/kanban.ts`, the ordered save queue into `lib/useSavedBoard.ts`, and the header into `components/BoardHeader.tsx`; `KanbanBoard` now only wires them together.
- [x] Frontend: move `fetch` calls into `lib/authApi.ts`, `lib/boardApi.ts` (`fetchBoard`, `saveBoard`), and `lib/aiApi.ts` (`sendChat`); move the sign-in screen into `components/SignInForm.tsx`.
- [x] Update `backend/AGENTS.md` and `frontend/AGENTS.md` to match the new structure; record lessons in `docs/lessons.md`.

Tests and checks: backend suite passed 24 tests (the new regression test fails against the old `move_card` logic). Frontend lint passed and 23 unit tests passed, including new tests for the board update helpers. The Docker build passed lint, unit tests, static export, and backend tests. Playwright passed all 9 tests against a temporary container built from the refactored image.

Success criteria: no user-visible behavior changes except the `move_card` fix; all backend, frontend unit, and browser tests pass.

## Part 12: Remediate Critical gaps from `docs/improvements.md`

Approved decisions (2026-12-28): keep FastAPI and SQLite; multiple boards deferred as High; 12C includes a small Activity list in the UI; Google sign-in added as 12B-2 (allowlisted emails, own board per account); nothing is pushed or committed to `ed-donner/pm`. The CI workflow is added as a file only, for the user to commit to their own repository later.

### Review of the gap analysis

Several Critical rows in `docs/improvements.md` describe a different, frontend-only codebase (it references `lib/board.ts`, `types/kanban.ts`, `GripVertical`, and `KanbanCardContent`, none of which exist here). Corrected assessment:

| Gap | Document says | Actual state | Proposed severity |
| --- | --- | --- | --- |
| Persistence | In-memory only | SQLite with transactional `PUT /api/board`; data survives reloads and container rebuilds. Real gaps: last-writer-wins full-board replace (no concurrency check) and a fixed `user_version = 1` with no migration runner. | Critical (integrity only) |
| Authentication and RBAC | None | Signed HTTP-only session cookie on protected routes. Real gaps: credentials hardcoded in code, no password hashing, logout does not revoke the token (a copied cookie stays valid for 24h), weak default `SESSION_SECRET`, no login throttling. SSO, MFA, and RBAC do not apply to a local single-user MVP. | Critical (hardening only) |
| Audit trail | None | Correct: no history of changes, including AI-applied changes. | Critical |
| Compliance and ops | Local build + tests | Correct in spirit. Real gaps: no security headers, health check, backup/restore, CI, or request logging. SOC 2, GDPR, KMS, and WAF tooling are out of scope for a local Docker app. | Critical (baseline only) |
| Boards and projects | 1 hardcoded board | One board per user is an explicit MVP limitation in `AGENTS.md`; the schema already supports multiple users. | High, deferred (not in this part) |

Other corrections: columns can already be added, renamed, and deleted; cards can already be edited; drag and drop is pointer-only (no `KeyboardSensor`), so keyboard drag is not supported today.

Recommendations I disagree with, and why:
- PostgreSQL with Prisma/Drizzle and Next.js Route Handlers: conflicts with the decided stack (FastAPI, SQLite, `uv`), and Route Handlers do not run in the `output: "export"` static build that FastAPI serves.
- Per-card REST endpoints, lexorank, and TanStack Query: unnecessary with one board per user. A board `version` check fixes the actual integrity risk with far less change.
- Security headers in `next.config.ts`: ignored by static export. FastAPI must set them.
- CSRF tokens: `SameSite=Lax` cookies plus FastAPI requiring a JSON body already block cross-site form posts. Verify this with a test instead of adding a mechanism.
- SSO/OIDC/MFA, RBAC, multi-tenancy, Redis, OpenTelemetry, Sentry, and KMS: out of scope for the local MVP; revisit when multiple users or a hosted deployment become requirements.

### Order and rationale

0. Finish Part 11 verification (the Playwright run was blocked by a missing browser install).
1. 12A Persistence integrity first: every later gap adds tables, so the migration runner is a prerequisite, and the version check changes the write path that audit logging hooks into.
2. 12B Auth second: 12B-1 hardens password login with server-side sessions, then 12B-2 adds Google sign-in on top of those sessions. Audit events need a trustworthy actor.
3. 12C Audit trail third: builds on the migration runner, the versioned write path, and session identity.
4. 12D Ops and security baseline last: wraps the finished feature set (health checks cover new tables, backups include audit data, CI runs every new test).

Each step ends with the full test pass: backend unittest, frontend lint and Vitest, Docker build, and Playwright against a separate test container. Lessons go in `docs/lessons.md`. Each step is a review gate.

### Step 0: Complete Part 11 verification

- [x] Finish installing the Chromium build that matches `@playwright/test` 1.58 and run all 9 Playwright tests against a temporary container: 9 passed.
- [x] Record the result in Part 11.

### 12A: Persistence integrity

- [x] Replace the fixed `PRAGMA user_version = 1` in `database.py` with an ordered list of migrations applied at startup in a transaction; existing v1 databases upgrade in place.
- [x] Migration 2: add `boards.version INTEGER NOT NULL DEFAULT 0`.
- [x] Return `board.version` from `GET /api/board`. `PUT /api/board` must send the current version; the write increments it in the same transaction, and a mismatch returns `412 Precondition Failed` without writing. (Changed from 409 during implementation: 409 is already used for nonempty-column and id conflicts, so the frontend could not tell them apart.)
- [x] Frontend: `useSavedBoard` sends the version from the latest successful save so queued saves do not conflict with each other. On `412`, show "Board changed elsewhere" with a reload action instead of retrying.
- [x] Update `docs/DATABASE.md`, `docs/kanban-schema.json`, `docs/kanban-example.json`, and the validator.

Tests: migrating a v1 database file preserves its data; a stale version returns 412 and leaves data unchanged; rapid sequential saves succeed; a Playwright two-page conflict shows the reload message.

Results: backend suite passed 28 tests (new: version increment and stale rejection, sequential saves, missing version, v1 migration). Frontend lint passed and 27 unit tests passed (new: 412 mapping, conflict and retry UI, queued saves use increasing versions). The Docker build passed. Playwright passed all 10 tests, including the new two-tab conflict test. A copy of the real `pm-data` volume upgraded from `user_version` 1 to 2 with identical board content. Your running `pm-app` container still uses the old image; restart it with the start script to apply 12A.

### 12B-1: Authentication and session hardening

- [x] Migration 3: add `users.password_hash` and seed `user` with a salted `hashlib.scrypt` hash of `password` (standard library, no new dependency). Login looks up the user by username and verifies the hash, so the MVP credentials still work but no longer live in code.
- [x] Migration 4: add `sessions` (`token_hash`, `user_id`, `expires_at`). The cookie holds a random opaque token and only its SHA-256 hash is stored. Logout deletes the session row (simpler than a `revoked_at` column, same effect), and expired sessions are removed on login. This removes `SESSION_SECRET` and its weak default.
- [x] Throttle failed logins in memory (for example, 5 failures per username in 5 minutes returns 429). The app runs as one process, so no shared store is needed.
- [x] Add a `COOKIE_SECURE` setting, off by default for `http://localhost`.
- [x] Add a test proving a cross-site form-encoded POST is rejected, instead of adding CSRF tokens.
- [x] Update `README.md` (remove `SESSION_SECRET`) and `backend/AGENTS.md`.

Tests: valid and invalid login; a copied cookie stops working after logout; an expired session returns 401; throttling returns 429 and resets after the window; form-encoded login is rejected; existing auth tests and Playwright sign-in flows still pass.

Results: backend suite passed 35 tests. New: salted hashing, hash stored in the database, unknown user rejected, server-side revocation of a copied cookie, expired session, only the token hash stored, throttling and reset after the window, failure count reset on success, and form-encoded login and board saves rejected (422, no cookie). Shared `tests/helpers.py` replaced duplicated setup in four test files. Frontend lint passed and 28 unit tests passed (new: throttled sign-in message). The Docker build passed and Playwright passed all 10 tests. On a copy of the real `pm-data` volume, the image upgraded `user_version` 1 to 4 with identical board content and a stored scrypt hash; over HTTP, a copied cookie returned 401 after logout and a correct password returned 429 after five failures. Existing browser sessions from the old signed-cookie scheme are invalid after the upgrade, so users sign in once more.

Review gate: 12B-1 is reviewed before 12B-2 starts.

### 12B-2: Sign in with Google (added 2026-12-28)

Decisions: Google sign-in is offered alongside `user` / `password`. Only emails listed in `GOOGLE_ALLOWED_EMAILS` can sign in. Each Google account becomes its own user with its own new board; the `user` account keeps its existing board. This lifts the "hardcoded sign-in only" limitation in `AGENTS.md`, so that line needs updating (your file; I will propose the wording, not change it silently).

Approach: OpenID Connect authorization code flow with PKCE, handled entirely by FastAPI with the existing `httpx` dependency plus `PyJWT[crypto]` for ID token signature checks. The browser never sees the client secret or Google tokens. It ends in the same server-side session as password login (12B-1).

Found while planning: column ids are global primary keys and the defaults (`backlog`, `done`, ...) are fixed strings, so seeding a second user's board as-is would fail. New boards get generated ids; the existing `user` board keeps its ids, so tests and existing data are unchanged.

Prerequisite, done by you in Google Cloud Console (console.cloud.google.com). Code and automated tests can start before this; only the final manual check needs it.

- [ ] Create or select a Google Cloud project for this app.
- [ ] Google Auth Platform > Branding (the OAuth consent screen): app name, user support email, and developer contact email. No authorized domain is needed for `localhost`.
- [ ] Audience: user type External (Internal is only for Google Workspace organizations). Leave publishing status as Testing and add each allowlisted email as a test user. Google then only lets those accounts through, as a second allowlist on top of `GOOGLE_ALLOWED_EMAILS`.
- [ ] Data access: scopes `openid`, `email`, and `profile` only. These are non-sensitive, so Google's app verification is not required.
- [ ] Clients > Create client: application type Web application. Authorized redirect URI: `http://localhost:8000/api/auth/google/callback`. It must match exactly: `http`, `localhost` (not `127.0.0.1`), port `8000`, and the path. Authorized JavaScript origins are not needed, because the flow runs on the server.
- [ ] Copy the client ID and client secret into `.env` (download the JSON at creation; the console may not show the secret again). Never commit `.env`.
- [ ] Allow a few minutes for new client settings to take effect before the first sign-in.

- [x] Configuration in `.env`: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ALLOWED_EMAILS` (comma-separated), and `APP_BASE_URL` (default `http://localhost:8000`). If the client ID or secret is missing, Google sign-in is hidden and its routes return 404.
- [x] Migration 5: add `users.email` and `users.google_sub` (unique, nullable). Accounts are matched on Google's stable `sub` claim, not on email.
- [x] Generalize seeding (implemented as `find_or_create_google_user(google_sub, email)` with a shared `_insert_default_columns`): new user id, board id, and column ids are UUIDs; default column titles are the same.
- [x] `GET /api/auth/providers` returns `{"google": true|false}` so the sign-in screen knows whether to show the button.
- [x] `GET /api/auth/google/login`: create random `state`, `nonce`, and PKCE verifier; store them in a short-lived (10 minute) HTTP-only `SameSite=Lax` cookie; redirect to Google's authorization endpoint with `scope=openid email profile` and `code_challenge` (S256).
- [x] `GET /api/auth/google/callback`: check `state` matches the cookie and clear the cookie; exchange the code at Google's token endpoint with the client secret and PKCE verifier; check the ID token's `iss`, `aud`, `exp`, `nonce`, and `email_verified`; check the email against the allowlist; find or create the user; create a session; redirect to `/`. Any failure redirects to `/?login_error=<code>` with a fixed, safe message and no provider details.
- [x] ID token signature (decided 2026-12-28): verify it against Google's published keys (JWKS) with `PyJWT[crypto]` (keys fetched with `httpx` and loaded into `jwt.PyJWKSet`, so tests can mock them; RS256 only), plus the `iss`, `aud`, `exp`, and `nonce` checks. Tests sign tokens with a local test key and serve a matching JWKS through the mocked transport.
- [x] Frontend: add a "Sign in with Google" button to `SignInForm` when the provider is enabled (a normal link to `/api/auth/google/login`), and show `login_error` messages. The board header shows the signed-in email.
- [x] Inject the HTTP transport into the Google client (as `ai_client.py` does) so tests never call Google.
- [x] Document setup in `README.md`: create an OAuth client (type "Web application") in Google Cloud Console with redirect URI `http://localhost:8000/api/auth/google/callback`, then add the values to `.env`. Update `backend/AGENTS.md` and `docs/DATABASE.md`. Step-by-step guide: `docs/googleClientSetup.md`.

Tests:
- Backend with a mocked Google token endpoint: successful first sign-in creates a user with a seeded board and a session; a second sign-in reuses the same user. Rejected cases: wrong or missing `state`, wrong `nonce`, wrong `aud` or `iss`, expired token, unverified email, email not on the allowlist, and token endpoint failure. Routes return 404 when Google is not configured.
- Isolation, now that real multiple users exist: user A cannot read or overwrite user B's board, including by sending B's column or card ids in a save.
- Frontend unit: the button shows only when enabled, and `login_error` messages display.
- Playwright: the button's redirect goes to `accounts.google.com` with `state`, `code_challenge`, and the right `redirect_uri` (intercepted, not followed); a callback error returns to the sign-in screen with a message; all existing tests still pass.
- [ ] Manual check by you, since it needs your Google account and credentials: sign in with an allowlisted account and get a new empty board; a non-allowlisted account is refused.

Results: backend suite passed 47 tests, including 12 new Google tests. ID tokens are signed with a local RSA key and the key set is served by a mocked transport, so the real signature check runs. Mutation check: removing the signature, audience, state, nonce, `email_verified`, or allowlist check each makes its targeted test fail; the unchanged code passes. Isolation: a Google user cannot read the `user` board or take over its column or card ids (409, `user` board unchanged). Frontend lint passed and 30 unit tests passed (new: Google button shown only when enabled, callback error shown and removed from the URL, "Signed in as"; `AuthenticatedApp` tests now mock `fetch` by URL instead of by call order). The Docker build passed. Playwright: 11 of 11 passed with test Google settings; with the normal `.env` the Google test skips and 10 passed. A copy of the real `pm-data` volume upgraded to `user_version` 5 with identical board content. Your manual Google sign-in check is still open.

Review gate: you review 12B-2, including the manual Google sign-in, before 12C.

### 12C: Audit trail

- [x] Migration 7: add `board_events` (`id`, `board_id`, `actor_user_id`, `source` (`user` or `ai`), `action`, `entity_type`, `entity_id`, `details` JSON, `created_at`), with SQLite triggers that abort any `UPDATE` or `DELETE` so the table is append-only.
- [x] In `replace_board`, diff the stored board against the incoming board in the same transaction and insert one event per change: card created, updated (changed fields with before and after values), moved, or deleted; column added, renamed, reordered, or deleted.
- [x] Label AI-confirmed saves: the sidebar confirm path sends `source: "ai"` with the save. The client sets this label, so it is informational, not a security control.
- [x] Stop saving on every keystroke when renaming a column in `KanbanColumn` (save on blur or Enter), so the log is not flooded and fewer requests are sent.
- [x] Add `GET /api/board/events?limit=50` (newest first, own board only).
- [x] A small "Activity" list in the UI (approved): an "Activity" button in the header opens a panel with the 50 newest events, AI changes marked "AI"; it reloads when opened and after each save.
- [x] Document the events in `docs/DATABASE.md`.

Tests: each change type produces the expected event; a failed save (409 or 422) writes no events; direct `UPDATE`/`DELETE` on `board_events` fails; an AI-confirmed save is labelled `ai`; the events endpoint requires sign-in; renaming a column creates one event.

Implementation notes (2026-12-28):
- Also added beyond the list: `board_version` on each event (groups one save's events) and `cards_reordered` for drag reorders within a column. Moves and reorders compare only the relative order of items present before and after, so deleting a column or card does not also log a reorder.
- `source` is a query parameter (`PUT /api/board?source=ai`, `user` by default; other values return 422), because the board document forbids extra fields. The browser adds it only for AI saves, so ordinary saves keep the plain URL. A retry after a failed AI save keeps the `ai` label.
- Column rename: saved on Enter or blur; Escape and an empty title restore the saved title (before, clearing a title caused a failed save). The input is keyed by title so a change from elsewhere, such as the AI, resets it.
- `AGENTS.md` sign-in wording updated as approved.

Results: backend suite passed 61 tests (9 new in `tests/test_board_events.py`: each card and column action with its details, reorder without false positives, version/actor/source/time, unchanged save, 412/409/422 saves write nothing, `UPDATE`/`DELETE` blocked by the triggers, newest first with `limit`, 401 without sign-in, other users' events hidden). Frontend lint passed and 39 unit tests passed (new: rename saves once on Enter or blur, empty or Escape keeps the title, a confirmed AI proposal saves with `ai`, Activity panel lists events with the AI badge, `saveBoard` URLs). The Docker build passed. Playwright passed 12 of 12 (new: Activity shows a rename and an AI-created card newest first with the AI badge; the rename test now presses Enter; the failed-save test matches `/api/board` by path, since the AI save now has a query string). A copy of the real `pm-data` volume upgraded from `user_version` 6 to 7 with all 3 users and boards and identical board content. `pm-app` restarted on the new image and reports `user_version` 7. Changes made before this release have no events.

Review gate: you review 12C before 12D.

### 12D: Operations and security baseline

- [x] Add FastAPI middleware that sets `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, and `frame-ancestors 'none'`. Check the static export's inline scripts first and allow only what the evidence requires.
- [x] Add `GET /api/health` (checks the database is reachable) and a Docker `HEALTHCHECK` that uses Python's `urllib`, since the slim image has no curl.
- [x] Log one structured line per request (method, path, status, duration, user id), never bodies, cookies, or the API key.
- [x] Rate-limit `POST /api/ai/chat` per user in memory to cap OpenRouter spend.
- [x] Add backup and restore scripts for macOS, Linux, and Windows in `scripts/`, using SQLite's online backup API inside the container and writing to a host folder.
- [x] Add a GitHub Actions workflow that builds the Docker image (which runs lint and all unit tests), runs Playwright against the container, and runs `npm audit --omit=dev` and `uvx pip-audit`.
- [x] Add backup and restore usage to `README.md`.

Tests: headers are present on `/` and `/api/*` and the UI still works under the CSP (Playwright); health returns 200 and the container reports healthy; the chat rate limit returns 429; a backup restored into a fresh volume reproduces the board and audit log; the workflow passes on a branch.

Implementation notes (2026-12-28):
- CSP evidence: the static export has 5 inline `<script>` blocks per page (Next's page data), no inline styles, self-hosted fonts, and no `eval`. The backend hashes every inline script in `app/static/**/*.html` at startup and allows exactly those (`script-src 'self' 'sha256-...'`), so no `'unsafe-inline'` is needed. Full policy: `default-src 'self'`, `style-src 'self'`, `img-src 'self' data: https://*.googleusercontent.com`, `font-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`. Also `X-Content-Type-Options: nosniff` and `Referrer-Policy: same-origin`. No HSTS, because the app runs over plain HTTP locally.
- Request log: one JSON line per request to stdout. It uses the path without the query string, because the Google callback carries the sign-in code there. Uvicorn's access log, which includes query strings, is turned off (`--no-access-log`). `require_user` records the user id for the log line.
- The AI limit covers both OpenRouter routes (`/api/ai/chat` and `/api/ai/connectivity`): 10 per user per minute, then 429 with `Retry-After`. The sidebar already shows the server's message.
- Health check: `--start-interval=2s`, so the container reports healthy within seconds instead of after the first 30 s interval.
- Backup and restore: `app/backup.py` (online backup API; restore checks integrity and schema version, then migrates). Scripts copy to and from the git-ignored `backups/`. A restore first takes a backup of the current data.
- Dependency audit: `npm audit --omit=dev` found Next 16.1.6 critical (and two smaller issues). Most of the advisories concern Next's server features (middleware, server actions, image optimizer), which a static export served by FastAPI does not use. Even so, I updated `next` and `eslint-config-next` to 16.5.3 and ran `npm audit fix`; production dependencies now show 0 vulnerabilities. Development-only tools still have advisories; they do not ship in the image. `pip-audit`: no known vulnerabilities.
- The upgrade's effects: the new lint rule `react-hooks/set-state-in-effect` flagged the Google callback error being set synchronously in an effect (it now appears when the session check finishes), and `next build` now type-checks test files, which surfaced the earlier missing Vitest imports and an untyped save mock. All fixed, so `tsc --noEmit` is clean for the first time.
- The workflow uses `actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-artifact@v7`, and `astral-sh/setup-uv@v10.4.2` (latest releases, checked on GitHub; setup-uv has no floating major tag, so `@v10` failed the first run with "unable to find version"). It passes `actionlint`; it has not run on GitHub yet, because nothing is pushed.

Results: backend suite passed 69 tests (8 new in `tests/test_operations.py`: headers on pages, API, and 404s; inline script hashing; health 200 and 503; one log line per request with the user id and without query strings, passwords, or cookies; AI limit per user with `Retry-After` and a window reset; backup and restore round trip including the activity log; older backup migrated; bad, empty, and missing files rejected with the live data unchanged). Frontend lint passed, `tsc --noEmit` passed, 39 unit tests passed. The Docker build passed on Next 16.5.3. The container reported `healthy` after 6 s. Playwright passed 13 of 13; every test now fails on any CSP violation, and a new test checks the headers and health. Proof that the CSP check works: with the hashes removed, Chromium reported 6 violations and the page did not render. Backups: `backup-windows.ps1` and `backup-linux.sh` both backed up the live `pm-app`; one backup restored into a fresh container matched the live users, boards, columns, cards, and activity log exactly; a junk file and a missing file were refused. `pm-app` restarted on the new image and is healthy. Open: the workflow's first run on GitHub, after you push.

Review gate: you review 12D. This completes Part 12.

### Out of scope for Part 12

Multiple boards or projects, SSO/MFA, RBAC, PostgreSQL, real-time sync, and compliance tooling. These can be planned after Part 12 if the MVP limitations in `AGENTS.md` change.

## Fix: dependent steps in one AI request (2026-12-28)

Reported: "Create a new column Archive and move an existing card to it" failed with "A proposed move refers to a column that does not exist".

Root cause, confirmed with a live model call: the prompt told the model never to give new items ids, and the backend generated the new column's UUID during validation, so a later operation could not refer to it. The model used the title (`"columnId": "Archive"`), which matched no column.

- [x] Let new cards and columns carry a temporary `id`; `validate_operations` maps it to the generated UUID and rewrites later `id` and `columnId` references. Reusing an existing or earlier id is rejected.
- [x] Update the prompt to explain temporary ids, and add an exact example reply. A live retry also showed the model sometimes adding an extra `"op"` key, which strict validation rejects; the example fixes the format instead of loosening validation.
- [x] Sidebar review labels show the names of items created or renamed earlier in the proposal instead of UUIDs (for example "Move 'Ship release' to Archive").
- [x] Update `docs/AI.md`.

Tests and checks: backend suite passed 49 tests (new: temporary ids across add_column, move_card, create_card, update_card, and rename_column with no temporary ids left in the result; rejection of a title used as an id, an id that already exists, and a reused temporary id). Frontend lint passed and 32 unit tests passed (new: labels for items created in the proposal, applying a move into a newly added column). Live model: 3 dependent multi-step requests run 3 times each and 1 plain question run 3 times, 12 of 12 handled correctly. End to end in a browser against a fresh container with the live model: your exact request produced "Add column 'Archive' | Move 'Ship release' to Archive", and after confirming and reloading, the card was saved in the new Archive column. The Docker build passed and Playwright passed all 11 tests.

## Fix: no Google button and "Could not save board" after the restart (2026-12-28)

Reported after setting up the Google client and restarting: no Google sign-in button, and the AI change to an Archive column showed "Could not save board".

Evidence: the running container had the new image and all Google settings, `/api/auth/providers` returned `{"google": true}`, and the served bundle contained the Google button and the new conflict message. All 10 `PUT /api/board` requests since the restart returned 422, and a save without `version` returns exactly that error ("board.version: Field required"). Conclusion: the browser tab was running the page loaded before the restart, which has no Google button and does not send `version`. Fix: reload the tab. Documented in `docs/googleClientSetup.md`.

Second bug found while tracing (same symptom, real code defect): for an AI `update_card` that changes only the title, `/api/ai/chat` returned `"details": null`. The browser applied it, and the save failed with 422. Proven with a reproduction before the fix.

- [x] `/api/ai/chat` leaves unset optional operation fields out of the response (`exclude_none` for operations; `"proposal": null` is kept for plain answers).
- [x] Regression test: a title-only `update_card` comes back without `details`, saves with 200, and keeps the existing details.
- [x] Confirmed the Google client settings with Google: the app's authorization request was answered with a redirect to Google's sign-in page, not `redirect_uri_mismatch` or `invalid_client`.

Tests and checks: backend suite passed 50 tests. The Docker build passed (lint and 32 frontend unit tests). Playwright passed all 11 tests with your real `.env`. `pm-app` was restarted on the fixed image.

## Signed-in user's name and photo (2026-12-28)

Requested: show the signed-in user's name, and the photo as an avatar.

- [x] Migration 6: `users.display_name` and `users.avatar_url`. Google sign-in stores the ID token's `name` and `picture` claims (already covered by the `profile` scope) and refreshes them on every sign-in.
- [x] `GET /api/me` returns the profile: `userId`, `username`, `name` (display name, falling back to the username), `email`, and `avatarUrl`. The board document's `user` object is unchanged, because saves compare it exactly.
- [x] Header shows the avatar, name, and email (when it differs from the name) next to "Log out". `UserAvatar` loads the photo without a referrer and falls back to the initial on a colored circle when there is no photo or it fails to load.
- [x] The 12C audit table becomes migration 7.
- [x] 12D note: the Content-Security-Policy must allow Google photos (done in 12D as `img-src https://*.googleusercontent.com`).

Tests and checks: backend suite passed 52 tests (new: name and photo stored and refreshed on the next sign-in, email fallback when the token has no name; `/api/me` profile for `user`). Frontend lint passed and 35 unit tests passed (new: Google profile badge, photo without referrer, initial fallback for no photo and for a failed load). The Docker build passed. Playwright passed all 11 tests (sign-in test now checks the badge). A copy of the real `pm-data` volume upgraded to `user_version` 6; all three users kept their boards and the `user` board was identical. `pm-app` restarted on the new image. Existing Google users get their name and photo at their next sign-in.

## Fix: header layout after adding Activity (2026-12-28)

Reported: the Activity button pushed the AI assistant button onto its own line, and the header looked off.

Root cause, from screenshots at 800, 1024, 1280, 1440, and 1920 px: the avatar badge, Log out, Activity, and AI assistant were separate items in one `flex-wrap justify-between` row. At 1280 px and below, whichever item no longer fit wrapped on its own (AI assistant dropped under the title), and `justify-between` spread the rest unevenly.

- [x] Group the account and the actions into one right-aligned block: name and Log out on top, Activity and AI assistant below.
- [x] From the `lg` breakpoint (1024 px) the row no longer wraps; the title block shrinks (`min-w-0 flex-1`) and its text wraps instead. Below that, the title has a 20rem basis, so the row wraps cleanly and the block stays right-aligned (`ml-auto`).
- [x] Playwright: the Activity test now closes the AI sidebar with the sidebar's own Close button, because the header toggle now sits under the open sidebar (the old wrapped layout had hidden this).

Checks: screenshots at 800, 1024, 1280, and 1440 px with a long Google-style name and email show the block intact and aligned. The Docker build passed (lint and 39 unit tests). Playwright passed 12 of 12. `pm-app` restarted on the new image.

## Fix: CI on Ubuntu 26.04 (2026-12-28)

The first CI runs failed. Run 1: `astral-sh/setup-uv@v10` does not exist (setup-uv has no floating major tag); pinned to `v10.4.2`. Run 2: the image build, unit tests, and health check passed on GitHub, but `npx playwright install --with-deps chromium` failed. Reproduced in a clean `ubuntu:26.04` container: Playwright 1.58.0 reports "Playwright does not support chromium on ubuntu26.04-x64", and `ubuntu-latest` is now Ubuntu 26.04. Playwright 1.66.1 installs there cleanly, so `@playwright/test` is upgraded to `^1.66.1`. Browser tests run locally in the official `mcr.microsoft.com/playwright:v1.66.1-noble` container against a test container, because installing new browsers on this Windows machine has hung before.

## Part 13: Organizations, roles, multiple boards, sign-up, and collaboration (started 2026-12-28)

Requested (Ralph loop, 4 iterations): the remaining items in `docs/improvements.md`, especially multiple organizations, multiple boards, self sign-up, card detail modal, comments, assignees, RBAC, a better look and feel, "truly enterprise grade".

Position on `docs/improvements.md` (it was written for a different, frontend-only codebase): keep FastAPI and SQLite, no Postgres, Redis, object storage, or WebSockets. Those add services this single-container local app does not need, and `AGENTS.md` asks for simplicity. The goal is the enterprise behavior (tenancy, roles, collaboration, auditability, usable UI) in the existing stack. Out of scope for this part: SAML/MFA, attachments, real-time sync, automation rules, webhooks, flow analytics, release management, subtasks and issue links. They can be planned next.

Design decisions:
- Tenancy: `organizations` and `memberships (organization_id, user_id, role)`. Roles: `admin` (members, boards, organization settings), `member` (edit boards, comment, AI), `viewer` (read only). One permission helper on the backend; every board route checks membership. Non-members get `404`, so other organizations' ids are not revealed.
- Boards belong to an organization (many per organization). Archived instead of deleted, because the audit log is append-only.
- Every user gets a personal workspace (organization) on sign-up or first Google sign-in. Migration 8 gives each existing user a workspace containing their current board, so nothing is lost.
- Sign-up with username and password (`POST /api/signup`), throttled per client. The seeded `user` / `password` demo account stays for tests and the existing data.
- Cards gain `assigneeId` (must be an organization member), `priority` (`low`, `medium`, `high`, `urgent`), and `dueDate`. A short key per card (for example `KAN-12`) is deferred.
- Comments in their own table and endpoints, so a comment never conflicts with a board save. `replace_board` updates rows in place instead of deleting and reinserting every card, which would otherwise delete all comments on each save.
- API: `/api/orgs`, `/api/orgs/{id}/members`, `/api/orgs/{id}/boards`, `/api/boards/{id}` (GET and PUT with `version`), `/api/boards/{id}/events`, `/api/boards/{id}/cards/{cardId}/comments`, `/api/boards/{id}/ai/chat`. The old single-board routes are removed.

Iterations:
- [x] 1. Backend: migration 8, permissions, sign-up, organizations, members, boards, card fields, comments, activity with actor names, AI per board, tests. Frontend switched to the new API with a board switcher and sign-up form, so the app keeps working. Pulled forward from iteration 2: card detail modal, comments UI, members dialog, role-aware (read-only) board.
- [ ] 2. Remaining collaboration and board management: rename and archive boards and organizations in the UI, refresh the organization list without a reload (a newly added member sees the organization only after reloading), restore archived boards, card keys.
- [ ] 3. Look and feel: app shell with sidebar navigation, refined cards (priority, assignee avatar, due date), search and quick filters.
- [ ] 4. Hardening and docs: end-to-end tests for roles and tenancy, accessibility pass, documentation.

### Iteration 1 results (2026-12-29)

Built:
- Backend: migration 8 (`organizations`, `memberships`, rebuilt `boards`, card `assignee_id`/`priority`/`due_date`, `comments`). New modules: `boards.py`, `organizations.py`, `workspace_routes.py`. `POST /api/signup` (validated, throttled to 5 per address per hour). Organization, member, board, comment, and per-board AI routes, with one access check per route (404 for non-members, 403 for a role that is too low, at least one admin kept). `replace_board` updates rows in place, so comments survive saves. Activity events carry the actor's name and record card field changes and comments.
- Frontend: `Workspace` with a sidebar (organization switcher, boards, create forms, members, signed-in user); the open board in the URL; sign-up on the sign-in page; `CardDetailModal` (all fields, status, delete with confirmation, comments, card history); compact cards with priority, assignee avatar, and due or overdue date; `MembersPanel` (add by username or email, change roles, remove, leave); read-only board for viewers; shared `Modal` and `request` helper. `createId` no longer needs a secure context.
- Docs: `DATABASE.md`, `AI.md`, the JSON schema, example, and validator, `README.md`, and the `AGENTS.md` files (root limitations updated for this request).

Tests: backend 88 passed (15 new in `test_organizations.py`, plus rewrites for the new routes, a version-7 to 8 upgrade test, and a rows-kept-in-place test). Frontend lint and `tsc --noEmit` clean; 52 unit tests passed (new: card modal fields, Escape, delete confirmation, comments, viewer read-only, sign-up, board switching and URL, members dialog, `moveCardToColumn`, `createId`). Docker build passed. Playwright: 16 of 16 passed in the official 1.66.1 container against a fresh app container (new: card modal fields, comments surviving a move, delete confirmation, a new account's boards and organizations isolated from others, an admin adding a viewer who reads but gets 403 on save), with no CSP violations. A copy of the real `pm-data` volume upgraded from version 7 to 8 with identical users, columns, cards, and activity, a workspace per user, and no foreign key problems. The live `pm-app` was backed up (`backups/pm-20261229-085904.sqlite3`) and restarted on version 8; it is healthy.

## Fix: Google sign-in failing after the restart (2026-12-29)

Reported: Google sign-in fails.

Root cause, with evidence:
- The live log showed both callbacks redirecting (302), each followed by `/api/me` returning 401, so no session was created. The callbacks took 0.6 and 1.5 s, so the state check had passed and Google had been called.
- The new user code was ruled out: `find_or_create_google_user` on a copy of the live data succeeded for both existing Google accounts and for a new one.
- The container clock measured 0.9 to 1.7 s behind Google, from the `Date` header over four samples. This followed the machine sleeping.
- PyJWT 2.15 rejects a token whose `iat` is even 1 s in the future (`ImmatureSignatureError: The token is not yet valid (iat)`) unless `leeway` is set. We set none, so every fresh Google token was rejected and shown as "Google sign-in failed."

Not caused by Part 13. The check was fragile, and the tests hid it, because the fake Google issued tokens with the server's own clock.

- [x] Allow `CLOCK_SKEW = 60` seconds when checking `iat` and `exp` (common OpenID Connect practice; tokens live for an hour).
- [x] Log each failed Google sign-in as one JSON line (`pm.auth`: `event`, `code`, `reason`), without tokens, claims, or secrets. Every failure path now has a reason, so the next failure can be read from `docker logs pm-app`.
- [x] Regression tests: tokens 1 s and 30 s ahead and 30 s behind are accepted; tokens an hour in the future or expired an hour ago are rejected; the failure log has the reason and no secret or JWT; a Google account from a version 7 database signs in after the upgrade and finds its old board in its new workspace.
- [x] Mutation check: with `CLOCK_SKEW = 0` the new test fails exactly as the user saw it (`/?login_error=failed` for a token 1 s ahead).
