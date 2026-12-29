# Lessons learnt

## Part 11: Refactor (2026-12-28)

- Refactors surface hidden bugs. While extracting lookup helpers in `ai_proposals.py`, the `move_card` branch was found to remove the card from the simulated board without adding it back, so any later operation on that card in the same proposal failed with "unknown card". A regression test (`test_allows_later_operations_on_a_moved_card`) was written first and shown to fail against the old logic before relying on the fix.
- Keep patch targets stable. Backend tests patch `app.main.complete` and `app.ai_proposals.complete`, so `complete` must stay imported by name in those modules when code is moved.
- `with closing(connect_database()) as connection, connection:` replaces hand-written commit/rollback/close. An explicit `BEGIN IMMEDIATE` inside it still works because `sqlite3` does not open an implicit transaction when one is already active.
- Pydantic `StringConstraints(strip_whitespace=True)` already strips proposal titles and summaries; extra `.strip()` calls were redundant.
- A Playwright failure is not always an app failure. The first end-to-end run failed because the Chromium build for the installed Playwright version was missing (`Executable doesn't exist`). Read the error before changing code.
- `npx playwright install` hangs on this Windows machine. The zip downloads in seconds, but extraction stops on the first DLL (`D3DCompiler_47.dll` left at 0 bytes, downloader idle, `__dirlock` held). Defender real-time protection is on and is the likely cause (not proven). Workaround: stop the install processes, delete the partial browser folder and `__dirlock`, then extract the downloaded `playwright-download-chromium-headless-shell-win64-<rev>.zip` from `%TEMP%` into `%LOCALAPPDATA%\ms-playwright\chromium_headless_shell-<rev>` with `Expand-Archive` and create an empty `INSTALLATION_COMPLETE` file. The tests only need the headless shell.
- Wait for the server before running browser tests (`until curl -sf .../api/hello; do sleep 1; done`) instead of a fixed sleep.
- Run end-to-end tests against a separate container (`-p 8001:8000`, no `pm-data` volume) so the user's running app and data are untouched.
- `npx tsc --noEmit` reports errors in some older test files that use Vitest globals without importing them. These existed before this refactor; ESLint, Vitest, and `next build` are unaffected.
- `python` is not on PATH on the Windows dev machine; use `uv run python` from `backend/`.

## Part 12A: Persistence integrity (2026-12-28)

- Python's `sqlite3` does not open implicit transactions for DDL (`CREATE`, `ALTER`). Migrations need an explicit `BEGIN IMMEDIATE` to be atomic; `executescript` also commits first, so run statements one by one.
- Pick status codes the client can tell apart. The plan said 409 for a stale version, but 409 already meant nonempty-column and id conflicts. A stale version now returns 412 Precondition Failed.
- A stale document can make an old test pass for the wrong reason. `test_nonempty_column_cannot_be_deleted` reused a document after saving it; with versions, its 409 could have been a conflict. The test now re-reads the board and checks the error detail.
- Keep the version outside the UI board state. Queued saves are snapshots made before earlier saves return, so a version stored in each snapshot would be stale. A ref updated from each save response fixes this.
- Next.js renders a hidden `role="alert"` route announcer, so `getByRole("alert")` is ambiguous in Playwright; match the message text instead.
- Git Bash rewrites container paths like `/from` in `docker run -v` arguments. Set `MSYS_NO_PATHCONV=1`.
- Check migrations against a copy of real data (copy the volume read-only into a scratch volume, start the new image on it, compare `GET /api/board` with the running app), not just against a fresh database.

## Part 12B-1: Authentication and session hardening (2026-12-28)

- Measure before optimizing. After adding scrypt, the backend suite went from about 1s to 32s. A timing check showed one scrypt hash (N=2^14, r=8) takes 0.36s on this machine, and each test hashes at seeding and on every login. Each hash records its own cost parameters, so `tests/helpers.py` patches `SCRYPT_N` to 2^4 and production keeps the real cost. The suite is back to about 5s.
- Short-circuit evaluation can undo a timing defense. `user is None or not verify_password(...)` skipped the dummy-hash check for unknown usernames, so they answered faster than known ones. Compute the password check unconditionally, then decide.
- Server-side sessions remove the need for a signing secret: the cookie is a random token, the database stores only its SHA-256, and logout deletes the row, so a copied cookie stops working everywhere. Deleting the row was simpler than the planned `revoked_at` column and has the same effect.
- When a backend change adds a status code (429), check what the UI shows for it. The sign-in screen showed "Incorrect username or password" for every failure, which would have been misleading when throttled.
- Shared test setup pays off once a cross-cutting change lands. Login now needs the database, which broke two test files that never started the app; one `AppTestCase` (temporary database, app startup, cheap hashing, `sign_in`) replaced four copies of setup code.
- Seed data that needs runtime values (a salted hash) belongs in the seeding step, not in a migration's static SQL, and should only be computed when missing.

## Part 12B-2: Sign in with Google (2026-12-28)

- Tests that pass first time need proof they can fail. A mutation check removed each security check (signature, audience, state, nonce, `email_verified`, allowlist) in turn; each made its targeted test fail.
- Make sure a mutation harness tests what you think it does. The first attempt re-executed the whole module, redefining `GoogleLoginError` while `main.py` kept the old class, so unrelated tests failed. The second ran the function in a copied namespace, so the patched `http_transport` was not seen and even the unchanged baseline failed. The fix: always run the unchanged baseline first, and define only the mutated function in the real module.
- With `verify_signature: False`, PyJWT also skips `exp`, `aud`, and `iss` checks. Never turn it off.
- PyJWT's `PyJWKClient` fetches keys with `urllib`, which bypasses an injected `httpx` transport. Fetch the JWKS with `httpx` and load it with `jwt.PyJWKSet.from_dict` so all Google traffic can be mocked.
- Column ids are global primary keys, so per-user boards cannot reuse fixed seed ids. This was caught while planning, not in production; new boards get UUID column ids.
- Playwright `page.route` was not invoked for the target of a redirect the browser followed (our 302 to `accounts.google.com`), so the navigation stalled until the test timed out. A probe that logs when the handler runs proved it. Check redirects with `api.get(url, { maxRedirects: 0 })` instead of following them in the browser.
- Mocking `fetch` by call order breaks as soon as a component adds a request (the sign-in screen now asks `/api/auth/providers`). Mock by URL.
- Cookies are per host name: a flow cookie set on `127.0.0.1` is not sent to `localhost`. Google sign-in must start on the same host as `APP_BASE_URL`; this is documented in `docs/googleClientSetup.md`.
- Never put a command that reads stdin (`cat > /dev/null`) in front of a non-interactive tool call; it waits forever.

## Fix: dependent AI operations (2026-12-28)

- Reproduce with the real model before fixing. A live call showed exactly what the model sent (`"columnId": "Archive"`, a title), which pointed to the cause: the prompt banned ids for new items, so later steps had no way to refer to them.
- When a server assigns ids, give clients (here, the model) a temporary reference scheme and rewrite references on the server. The browser then only ever sees real ids.
- Describe structured output with an exact example, not just field lists. Without one, the model added an extra `"op"` key; with one, 12 of 12 live runs were valid. Prefer fixing the prompt over loosening validation, which would also hide real mistakes.
- Live LLM checks are a sample, not a proof: run each prompt several times and report the counts.
- When an end-to-end result looks contradictory (no Archive column, yet the card has left Backlog), suspect the check first. React sets an input's value as a property, so `input[value="Archive"]` matched nothing; reading the saved board through the API gave the real answer.

## Fix: stale tab and null fields (2026-12-28)

- After restarting the app on a new image, an open tab keeps running the old page. It can sign in again (new session) but still sends requests in the old format. Logs showing every save failing the same way, plus a server that verifiably serves the new bundle, point to the client. Reload before debugging further.
- Check the server's view first (container image, env vars by name and length only, `/api/auth/providers`, log status codes) before touching code. It separated the stale-tab cause from a real bug.
- A Pydantic `model_dump` includes unset optional fields as `null`. When the client treats "present" as "set" (`!== undefined`), dump with `exclude_none` so the response matches the TypeScript type, where those fields are optional.
- You can confirm an OAuth client and redirect URI without signing in: request the authorization URL and check that Google answers with a redirect to its sign-in page rather than an error page.

## Signed-in user's name and photo (2026-12-28)

- Put profile data on `/api/me`, not inside the board document: `PUT /api/board` compares the document's `user` object exactly, so extra fields there would break saves.
- Store values from the identity provider at sign-in and refresh them each time, so a changed Google name or photo follows without a separate sync.
- Google photo URLs can refuse requests that carry a referrer; use `referrerPolicy="no-referrer"` and an `onError` fallback so a broken image never leaves an empty circle.
- Next's lint rule prefers `next/image`, but the static export has no image optimizer; a plain `img` with a one-line, explained lint exception is the simpler fit.

## 12C: Audit trail (2026-12-28)

- Record events in the same transaction as the change they describe. A rejected save then leaves no trace without any extra cleanup code, and the tests can prove it by counting rows.
- Detect reorders by comparing only the items present both before and after. Comparing raw positions logs a false "reordered" every time something is deleted and the positions close up.
- Store the titles in each event's details. The card or column may be deleted later, and an event that only holds an id cannot be read then.
- Changing a URL (adding `?source=ai`) silently breaks Playwright routes that match the exact URL: `**/api/board` does not match `/api/board?source=ai`. The failed-save test timed out until the route matched on `url.pathname`. Search the tests for every URL you change.
- An input that saves on every keystroke floods both the server and the audit log. Saving on blur or Enter also fixed an older bug: clearing a column title used to send an invalid save.
- `tsc --noEmit` reports errors in test files because they use Vitest globals without type declarations. This was already the case before 12C (same errors on the unchanged tree), and the build and lint are unaffected. Check that a type error is new before chasing it.
- In Windows PowerShell 5.1, redirecting a script's output (`*> $null`) while `$ErrorActionPreference = "Stop"` turns docker's progress output on stderr into a terminating error. Run the start script as its own process, without the redirect.

## Fix: header layout (2026-12-28)

- Look at layout at several widths before changing it. At 1440 px and wider the header looked fine; the problem only showed at 1280 px and below, which is a common laptop width.
- Group related controls in one flex container so they wrap together. Separate items in a `flex-wrap justify-between` row wrap one by one and leave uneven gaps.
- A `flex-1` item starts with a basis of 0, so it never makes the row wrap; it just gets squeezed (the title became one word per line at 800 px). Give it a real basis (`basis-80`) when the row should wrap on small screens.
- Test against realistic content. A long Google name and email made the badge much wider than the seeded `user`; mocking `/api/me` in a screenshot script showed this without a real Google account.
- A layout change can break tests that click by position: the header's AI toggle now sat under the open sidebar. Click the control a person would use (the sidebar's own Close button).

## 12D: Operations and security baseline (2026-12-28)

- Base a CSP on what the build actually emits. The static export has fixed inline scripts, so hashing them at startup allows exactly those without `'unsafe-inline'`. Prove the policy both ways: zero violations across every browser test, and a broken page (6 violations) when the hashes are removed. That second check shows the listener catches problems.
- Watch every logger, not just yours. Uvicorn's access log writes full URLs, including the Google callback's `code`. Log the path only, and turn the default access log off.
- Docker's `HEALTHCHECK` waits a full `--interval` before its first check. `--start-interval` makes a fresh container report healthy within seconds, which CI needs.
- Test destructive scripts somewhere other than the user's data. Backups only read, so they ran against the live app. The restore was proven in a fresh container with the same commands and compared row for row.
- `npm audit` findings deserve a look before you act. Most Next advisories concerned server features a static export does not use. Upgrading was still cheap, and it is the only way to keep the CI audit step meaningful.
- A framework upgrade can bring stricter checks: a new hooks lint rule, and type-checking of test files during `next build`. Both found real gaps, including an untyped mock that hid a wrong argument count. Fix them rather than turning the checks off.
- Pin GitHub Actions to the current major versions (checked through the GitHub API, not from memory), and run `actionlint` locally when the workflow cannot run before a push.
- Check that an action's tag actually exists, not just its latest release. `astral-sh/setup-uv` publishes only full version tags (`v10.4.2`), so `@v10` failed the first CI run at "Set up job". `actionlint` does not catch this; `GET /repos/<owner>/<repo>/git/ref/tags/<tag>` does.
- `ubuntu-latest` moves. It became Ubuntu 26.04, which Playwright 1.58 refuses (`--with-deps` cannot install its packages). Reproduce CI failures in a container of the same OS when the logs need sign-in to read.
- Browsers treat plain HTTP on any host other than `localhost` or `127.0.0.1` as insecure, and `crypto.randomUUID()` is unavailable there. Browser tests that reached the app as `http://pm-e2e:8000` could not add cards. Run them from the app's network namespace (`--network container:pm-e2e`, then `127.0.0.1`), and do not rely on secure-context-only APIs for core features.
- Copying a Windows `node_modules` folder through a bind mount took 13 minutes. Exclude it with `tar --exclude` and run `npm ci` inside the container.

## Part 13, iteration 1: organizations, roles, boards, sign-up, card modal, comments (2026-12-29)

- Check how a save writes rows before adding anything that references them. `replace_board` deleted and reinserted every card, so a `comments` table with `ON DELETE CASCADE` would have lost every comment on each save. Updating rows in place (after shifting positions out of the way of the unique constraints) keeps row identity; a test compares `rowid`s before and after a move.
- An upsert can quietly take over another tenant's row. Insert ids that are new to the board with a plain `INSERT`, so an id that belongs to another board still fails with an integrity error (409) as it did before.
- Rebuilding a table that others reference (SQLite cannot drop a `UNIQUE NOT NULL` column) needs `PRAGMA foreign_keys = OFF`, which cannot change inside a transaction. Turn it off before `BEGIN`, rebuild, and require an empty `PRAGMA foreign_key_check` before commit.
- Return 404, not 403, to non-members, so ids from other organizations reveal nothing; return 403 only to members whose role is too low.
- Order lists by insertion (`rowid`) when rows can share a timestamp. Two organizations created in the same second sorted by name.
- dnd-kit's `attributes` give a sortable item `role="button"`. With a real button inside, the card became a button inside a button, and its accessible name included the inner one, which also made test locators ambiguous. Without a keyboard sensor the attributes add nothing, so cards use only the pointer listeners.
- The new React lint rule treats any state update reachable synchronously from an effect as a cascading render, even through a called function. Start the work with a promise and update state in its callbacks.
- An open page does not learn about memberships granted later. The organization list loads with the page, so a newly added member sees the organization after a reload.
- A machine that sleeps makes background runs look hung ("Up 10 hours"). Check the processes and clocks inside the container before killing anything.

## Fix: Google sign-in and clock skew (2026-12-29)

- Allow clock skew when checking token times. PyJWT rejects an `iat` one second in the future unless `leeway` is set, and real clocks drift (here after the machine slept). The result was a total outage of Google sign-in that looked like a code regression.
- Test fakes inherit your assumptions. The fake Google issued tokens with the server's own clock, so the tests could never see skew. Add cases with clocks out of step in both directions.
- Swallowed errors need a log line. The callback turned every failure into a fixed code for the user and recorded nothing, so the diagnosis took measurements instead of one log read. Log the reason (never tokens or secrets) wherever an error becomes a user-facing code.
- When a feature breaks after a release, first test whether your change broke it (here, replaying user creation on a copy of the live data), then look at what changed in the environment (clock, host, cookies).
