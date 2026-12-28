# SQLite data model

## Storage

Use Python's built-in `sqlite3` module. Store the database at `/app/data/pm.sqlite3` inside the container; the existing `pm-data` Docker volume keeps it across container rebuilds. Enable `PRAGMA foreign_keys = ON` for every connection. `PRAGMA user_version` records the schema version. `MIGRATIONS` in `backend/app/database.py` is an ordered list; at startup every migration after the stored version runs, followed by default-board seeding, in one transaction. A new file runs all of them; an existing file only runs the new ones. Released migrations are never edited; schema changes append a new migration. No ORM or migration package is needed.

## Tables

- `users`: `id` (text primary key), `username` (text, unique), and `password_hash` (text, nullable, added in migration 3). The MVP account is `user`; startup seeds its password `password` as a salted scrypt hash (`scrypt$N$r$p$salt$hash`) if none is stored.
- Migration 5 adds `users.email` and `users.google_sub` (unique index; several NULLs allowed). Google accounts are matched on `google_sub`; on first sign-in the user gets a UUID id, `username` set to the email, and a new board whose column ids are UUIDs (column ids are global primary keys, so only the `user` board uses the fixed ids `backlog` and so on).
- Migration 6 adds `users.display_name` and `users.avatar_url`, set from the Google ID token's `name` and `picture` claims and refreshed on every Google sign-in. `GET /api/me` returns them as `name` (falling back to `username`) and `avatarUrl`.
- `sessions` (migration 4): `token_hash` (text primary key, SHA-256 of the random cookie token), `user_id` (foreign key to `users.id`, cascades on delete), and `expires_at` (Unix seconds). The cookie token itself is never stored. Logout deletes the row; expired rows are removed when a new session is created.
- `boards`: `id` (text primary key), `user_id` (text, required, unique foreign key to `users.id`), and `version` (integer, default 0, added in migration 2). The unique user id enforces one board per user.
- `columns`: `id` (text primary key), `board_id` (text, required foreign key to `boards.id`), `title` (nonempty text), and `position` (nonnegative integer). `(board_id, position)` is unique.
- `cards`: `id` (text primary key), `column_id` (text, required foreign key to `columns.id`), `title` (nonempty text), `details` (text, default empty), and `position` (nonnegative integer). `(column_id, position)` is unique.

Use UUID strings for generated board, column, and card ids. Keep column and card positions zero-based and contiguous when saving a reorder. A card's board is determined through its column, which avoids storing a second board id that could disagree.

## Defaults and operations

Create the first user's board with these columns, in order: Backlog, Selected for Development, In Progress, Done. Start with no cards. New columns append to the end; renaming changes only the title. Moving a card changes its column and position in one transaction.

Only empty columns can be deleted. The API rejects deletion when cards remain in that column; the user must move or delete those cards first. The foreign key uses `ON DELETE RESTRICT` so a direct delete cannot orphan cards. Deleting a card or an empty column compacts the remaining positions in a transaction.

## JSON contract

[`kanban-schema.json`](kanban-schema.json) describes the API document shape and [`kanban-example.json`](kanban-example.json) shows the initial board. Run `node docs/validate-kanban-example.mjs` to check the example's fields, ownership, references, and ordering. `GET /api/board` returns this document; `PUT /api/board` atomically replaces it for the authenticated user. SQLite constraints enforce unique board ownership and ordering. API validation enforces that `board.userId` matches the signed-in user and that each `card.columnId` refers to a column on that user's board; JSON Schema alone cannot enforce those cross-object references or uniqueness by a selected property.

## Concurrent saves

`board.version` counts saved changes. `PUT /api/board` must send the version it was based on. The save checks it and increments it inside the same `BEGIN IMMEDIATE` transaction, and returns the stored board with the new version. A stale version returns `412 Precondition Failed` and writes nothing, so a second tab or window cannot silently overwrite newer changes. The frontend sends each queued save with the version returned by the previous save; on `412` it offers to reload the board.
