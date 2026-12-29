# Checkpoint and handoff (2026-12-29)

Read this first when you return. Details for each step are in `docs/PLAN.md` (what was done, and why) and `docs/lessons.md` (what was learned).

## Where things stand

- **Live app:** `pm-app` runs at <http://localhost:8000> on database schema version 8 and reports healthy. Accounts: the demo `user` / `password` account, two Google accounts, and a password account created during testing. Each has a personal workspace holding its earlier board.
- **Backups:** `backups/` (git-ignored) holds three snapshots. `pm-20261229-085904.sqlite3` was taken just before the upgrade to version 8. Restore with `scripts/restore-*` (see `README.md`).
- **Git:** everything, including this file, is committed and pushed to `main` at `github.com/amit-mittal-0509/kanban-studio`. The commit before it (`54aee57`) had a green CI run; check the CI result of the latest commit when you return.
- **Tests at this checkpoint:** backend 91 passed; frontend lint and `tsc --noEmit` clean, 52 unit tests passed; Playwright 16 of 16 passed against a fresh container.
- **To check:** Google sign-in after the clock-skew fix. It could not be tried here, because it needs your Google account. If it fails, `docker logs pm-app` now shows a `google_sign_in_failed` line with the reason.

## History of this work (chronological)

1. Reviewed the project and refactored the monolithic modules (Part 11).
2. Reviewed `docs/improvements.md` and planned the Critical gaps (Part 12). Kept FastAPI and SQLite; deferred multiple boards at the time.
3. Part 12A: persistence integrity (migration runner, optimistic concurrency with `version` and HTTP 412).
4. Part 12B-1: auth hardening (scrypt password hashes, server-side sessions, login throttling).
5. Part 12B-2: Google sign-in (OIDC with PKCE, PyJWT signature checks, email allowlist). Setup steps are in `docs/googleClientSetup.md`.
6. Fixes: dependent AI operations (temporary ids), the stale browser tab after a restart, null fields in AI updates.
7. The signed-in user's name and Google photo in the header.
8. Part 12C: append-only activity log (`board_events`) and the Activity panel; column renames save on blur or Enter.
9. A header layout fix after the Activity button was added.
10. Part 12D: CSP with hashed inline scripts, health check, JSON request log, AI rate limit, backup and restore scripts, GitHub Actions CI, Next.js 16.5.3.
11. Committed and pushed. CI was fixed twice: the `setup-uv` tag did not exist, then Playwright 1.58 did not support Ubuntu 26.04 (upgraded to 1.66.1).
12. Part 13, iteration 1 (started with a Ralph loop: "make it enterprise grade"): organizations with admin, member, and viewer roles; many boards per organization; self sign-up; card detail modal with assignee, priority, due date, and comments; members dialog; read-only board for viewers; a sidebar to switch organizations and boards. Migration 8.
13. Fix: Google sign-in failed because the machine's clock was about a second behind Google's and token checks allowed no skew. Now 60 s of skew is allowed, failures are logged, and regression tests cover it.

## What is next (Part 13, iterations 2 to 4)

The Ralph loop was cancelled at iteration 1 of 4 when you paused. Remaining work, also listed in `docs/PLAN.md` Part 13:

- **Iteration 2:** rename and archive boards and organizations in the UI; restore archived boards; refresh the organization list without a reload (a newly added member sees the organization only after reloading); short card keys (for example `KAN-12`).
- **Iteration 3:** look and feel; search and quick filters (assignee, priority, due date); swimlanes or grouping if worthwhile.
- **Iteration 4:** accessibility pass, more end-to-end coverage of roles and tenancy, documentation.
- **Deliberately out of scope so far:** SAML or MFA, attachments, real-time sync, automation rules, webhooks, flow analytics, releases, subtasks and issue links. The position is to keep FastAPI, SQLite, and a single container, with no Postgres, Redis, object storage, or WebSockets.

To restart the loop with the same task:

```
/ralph-loop:ralph-loop WORK ON THE REMAINING ITEMS in IMPROVEMENTS.MD, such as multiple organizations, multiple boards, user sign up using own user id password, instead of fixed user/password, card opening in modal, and comments can be added in the card. card can be assigned and RBAC should also be there. Fix all the remaining improvement areas, improve the look and feel of the webpage, in short make it truly enterprise grade --max-iterations 3
```

## Working rules agreed during the conversation

- Record each step in `docs/PLAN.md` and each lesson in `docs/lessons.md`. Run all tests and confirm before concluding.
- Commit or push only when asked. Push to `amit-mittal-0509/kanban-studio`, never to `ed-donner/pm`.
- Never print or commit secrets from `.env`; refer to variables by name and length only.
- Recommendations in `docs/improvements.md` can be wrong; disagree where the evidence says so.
- Find the root cause with evidence before fixing; add a regression test for each bug.

## How to run and test

- **Start or stop:** `powershell -ExecutionPolicy Bypass -File scripts/start-windows.ps1` (or `stop-windows.ps1`). The build runs lint and all unit tests.
- **Backend tests:** from `backend/`, `uv run python -m unittest discover -s tests`. There is no `python` on the Windows PATH; use `uv run`.
- **Frontend:** from `frontend/`, `npm run lint`, `npx tsc --noEmit`, `npm run test:unit`.
- **Browser tests:** installing Playwright browsers on this Windows machine has hung before, so run them in the official container against a fresh app container, from the app's network namespace. This keeps `127.0.0.1` as the origin, a secure context; `http://pm-e2e:8000` is not one, and `crypto.randomUUID()` would be missing there. From Git Bash in the project root:

  ```sh
  docker build -t pm-app:local .
  docker rm -f pm-e2e; docker run -d --name pm-e2e --env-file .env pm-app:local
  MSYS_NO_PATHCONV=1 docker run --rm --network container:pm-e2e -v "$(pwd -W)/frontend:/src:ro" mcr.microsoft.com/playwright:v1.66.1-noble bash -c \
    "mkdir /w && tar -C /src --exclude=./node_modules --exclude=./test-results --exclude=./.next --exclude=./out -cf - . | tar -C /w -xf - && cd /w && npm ci && E2E_BASE_URL=http://127.0.0.1:8000 npx playwright test"
  docker rm -f pm-e2e
  ```

  Use a fresh `pm-e2e` per run: sign-ups are limited to 5 per address per hour, and the suite creates two accounts.
- **Before upgrading live data:** test the migration on a copy of the `pm-data` volume, then back up with `scripts/backup-windows.ps1`.

## Environment quirks on this machine

- Git Bash rewrites container paths in `docker -v` arguments; set `MSYS_NO_PATHCONV=1`.
- Heredocs that contain apostrophes break in the Bash tool; write such files with an editor or the Write tool.
- In Windows PowerShell 5.1, do not redirect the start script's output (`*> $null`); docker's progress on stderr then becomes a terminating error. Run it as its own `powershell -File` process.
- After the machine sleeps, the clock can drift and background containers can look hung ("Up 10 hours"). Check the processes and clocks inside the container before killing anything.
- `frontend/test-results/` holds artifacts from local Playwright runs and is git-ignored.
