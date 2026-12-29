import os
import sqlite3
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from app.passwords import hash_password

DEFAULT_COLUMNS = [
    ("backlog", "Backlog"),
    ("selected-for-development", "Selected for Development"),
    ("in-progress", "In Progress"),
    ("done", "Done"),
]
# The current UTC time in the same ISO 8601 form as now(), for use inside SQL.
_NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%S+00:00', 'now')"


class UsernameTakenError(Exception):
    pass


def database_path() -> Path:
    return Path(os.getenv("DATABASE_PATH", "/app/data/pm.sqlite3"))


def connect_database() -> sqlite3.Connection:
    path = database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=30)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


# Ordered schema migrations; migration N (1-based) brings PRAGMA user_version to N.
# Never edit a released migration: append a new one.
MIGRATIONS: list[list[str]] = [
    [
        """CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT NOT NULL UNIQUE
        )""",
        """CREATE TABLE IF NOT EXISTS boards (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE
        )""",
        """CREATE TABLE IF NOT EXISTS "columns" (
            id TEXT PRIMARY KEY,
            board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            title TEXT NOT NULL CHECK (length(trim(title)) > 0),
            position INTEGER NOT NULL CHECK (position >= 0),
            UNIQUE (board_id, position)
        )""",
        """CREATE TABLE IF NOT EXISTS cards (
            id TEXT PRIMARY KEY,
            column_id TEXT NOT NULL REFERENCES "columns"(id) ON DELETE RESTRICT,
            title TEXT NOT NULL CHECK (length(trim(title)) > 0),
            details TEXT NOT NULL DEFAULT '',
            position INTEGER NOT NULL CHECK (position >= 0),
            UNIQUE (column_id, position)
        )""",
        "CREATE INDEX IF NOT EXISTS cards_column_id_idx ON cards(column_id)",
    ],
    ["ALTER TABLE boards ADD COLUMN version INTEGER NOT NULL DEFAULT 0"],
    ["ALTER TABLE users ADD COLUMN password_hash TEXT"],
    [
        """CREATE TABLE sessions (
            token_hash TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL
        )""",
        "CREATE INDEX sessions_user_id_idx ON sessions(user_id)",
    ],
    [
        "ALTER TABLE users ADD COLUMN email TEXT",
        "ALTER TABLE users ADD COLUMN google_sub TEXT",
        "CREATE UNIQUE INDEX users_google_sub_idx ON users(google_sub)",
    ],
    [
        "ALTER TABLE users ADD COLUMN display_name TEXT",
        "ALTER TABLE users ADD COLUMN avatar_url TEXT",
    ],
    [
        """CREATE TABLE board_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            board_id TEXT NOT NULL REFERENCES boards(id),
            board_version INTEGER NOT NULL,
            actor_user_id TEXT NOT NULL REFERENCES users(id),
            source TEXT NOT NULL CHECK (source IN ('user', 'ai')),
            action TEXT NOT NULL,
            entity_type TEXT NOT NULL CHECK (entity_type IN ('board', 'card', 'column')),
            entity_id TEXT NOT NULL,
            details TEXT NOT NULL,
            created_at TEXT NOT NULL
        )""",
        "CREATE INDEX board_events_board_id_idx ON board_events(board_id, id)",
        """CREATE TRIGGER board_events_no_update BEFORE UPDATE ON board_events
            BEGIN SELECT RAISE(ABORT, 'board_events is append-only'); END""",
        """CREATE TRIGGER board_events_no_delete BEFORE DELETE ON board_events
            BEGIN SELECT RAISE(ABORT, 'board_events is append-only'); END""",
    ],
    # 8: organizations with role-based memberships; many boards per organization; card fields; comments.
    # boards is rebuilt (its user_id column was UNIQUE NOT NULL), so initialize_database runs migrations
    # with foreign key enforcement off and checks foreign keys before committing.
    [
        """CREATE TABLE organizations (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL CHECK (length(trim(name)) > 0),
            created_at TEXT NOT NULL
        )""",
        """CREATE TABLE memberships (
            organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            role TEXT NOT NULL CHECK (role IN ('admin', 'member', 'viewer')),
            PRIMARY KEY (organization_id, user_id)
        )""",
        "CREATE INDEX memberships_user_id_idx ON memberships(user_id)",
        f"""INSERT INTO organizations (id, name, created_at)
            SELECT 'org-' || id, coalesce(display_name, username) || '''s workspace', {_NOW_SQL} FROM users""",
        "INSERT INTO memberships (organization_id, user_id, role) SELECT 'org-' || id, id, 'admin' FROM users",
        """CREATE TABLE boards_new (
            id TEXT PRIMARY KEY,
            organization_id TEXT NOT NULL REFERENCES organizations(id),
            name TEXT NOT NULL CHECK (length(trim(name)) > 0),
            version INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            archived_at TEXT
        )""",
        f"""INSERT INTO boards_new (id, organization_id, name, version, created_at)
            SELECT id, 'org-' || user_id, 'My board', version, {_NOW_SQL} FROM boards""",
        "DROP TABLE boards",
        "ALTER TABLE boards_new RENAME TO boards",
        "CREATE INDEX boards_organization_id_idx ON boards(organization_id)",
        "ALTER TABLE cards ADD COLUMN assignee_id TEXT REFERENCES users(id)",
        "ALTER TABLE cards ADD COLUMN priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent'))",
        "ALTER TABLE cards ADD COLUMN due_date TEXT",
        """CREATE TABLE comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
            author_id TEXT NOT NULL REFERENCES users(id),
            body TEXT NOT NULL CHECK (length(trim(body)) > 0),
            created_at TEXT NOT NULL
        )""",
        "CREATE INDEX comments_card_id_idx ON comments(card_id, id)",
    ],
]


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def migrate(connection: sqlite3.Connection) -> None:
    current = connection.execute("PRAGMA user_version").fetchone()[0]
    for version, statements in enumerate(MIGRATIONS[current:], start=current + 1):
        for statement in statements:
            connection.execute(statement)
        connection.execute(f"PRAGMA user_version = {version}")


def initialize_database() -> None:
    with closing(connect_database()) as connection:
        # Rebuilding a referenced table (migration 8) needs foreign keys off. The setting cannot
        # change inside a transaction, so it is set first and the result is checked before commit.
        connection.execute("PRAGMA foreign_keys = OFF")
        with connection:
            # sqlite3 does not open implicit transactions for DDL, so begin explicitly
            # to make the migrations and seeding atomic.
            connection.execute("BEGIN IMMEDIATE")
            migrate(connection)
            _seed_default_board(connection)
            if connection.execute("PRAGMA foreign_key_check").fetchall():
                raise RuntimeError("Database migration left broken foreign keys")


def _seed_default_board(connection: sqlite3.Connection) -> None:
    connection.execute("INSERT OR IGNORE INTO users (id, username) VALUES ('user', 'user')")
    stored_hash = connection.execute("SELECT password_hash FROM users WHERE id = 'user'").fetchone()["password_hash"]
    if stored_hash is None:
        connection.execute("UPDATE users SET password_hash = ? WHERE id = 'user'", (hash_password("password"),))
    connection.execute(
        "INSERT OR IGNORE INTO organizations (id, name, created_at) VALUES ('org-user', ?, ?)",
        ("user's workspace", now()),
    )
    connection.execute("INSERT OR IGNORE INTO memberships VALUES ('org-user', 'user', 'admin')")
    connection.execute(
        "INSERT OR IGNORE INTO boards (id, organization_id, name, created_at) VALUES ('board-user', 'org-user', 'My board', ?)",
        (now(),),
    )
    if not connection.execute('SELECT 1 FROM "columns" WHERE board_id = ?', ("board-user",)).fetchone():
        _insert_default_columns(connection, "board-user", [column_id for column_id, _ in DEFAULT_COLUMNS])


def _insert_default_columns(connection: sqlite3.Connection, board_id: str, column_ids: list[str]) -> None:
    connection.executemany(
        'INSERT INTO "columns" (id, board_id, title, position) VALUES (?, ?, ?, ?)',
        [
            (column_id, board_id, title, position)
            for position, (column_id, (_, title)) in enumerate(zip(column_ids, DEFAULT_COLUMNS))
        ],
    )


def create_board(connection: sqlite3.Connection, organization_id: str, name: str) -> str:
    # Column ids are global primary keys, so every new board needs its own.
    board_id = str(uuid4())
    connection.execute(
        "INSERT INTO boards (id, organization_id, name, created_at) VALUES (?, ?, ?, ?)",
        (board_id, organization_id, name, now()),
    )
    _insert_default_columns(connection, board_id, [str(uuid4()) for _ in DEFAULT_COLUMNS])
    return board_id


def create_organization(connection: sqlite3.Connection, admin_id: str, name: str) -> str:
    """Create an organization with one board, administered by admin_id."""
    organization_id = str(uuid4())
    connection.execute("INSERT INTO organizations (id, name, created_at) VALUES (?, ?, ?)", (organization_id, name, now()))
    connection.execute("INSERT INTO memberships VALUES (?, ?, 'admin')", (organization_id, admin_id))
    create_board(connection, organization_id, "My board")
    return organization_id


def create_password_user(username: str, password: str, name: str | None) -> str:
    """Create a user with a personal workspace. Raises UsernameTakenError."""
    user_id = str(uuid4())
    password_hash = hash_password(password)
    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if connection.execute("SELECT 1 FROM users WHERE username = ? OR email = ?", (username, username)).fetchone():
            raise UsernameTakenError
        connection.execute(
            "INSERT INTO users (id, username, password_hash, display_name) VALUES (?, ?, ?, ?)",
            (user_id, username, password_hash, name),
        )
        create_organization(connection, user_id, f"{name or username}'s workspace")
    return user_id


def find_or_create_google_user(google_sub: str, email: str, name: str | None, picture: str | None) -> str:
    """Return the user id for a Google account, creating the user and a personal workspace on first
    sign-in. Email, name, and photo are refreshed on every sign-in."""
    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        user = connection.execute("SELECT id FROM users WHERE google_sub = ?", (google_sub,)).fetchone()
        if user is not None:
            connection.execute(
                "UPDATE users SET email = ?, display_name = ?, avatar_url = ? WHERE id = ?",
                (email, name, picture, user["id"]),
            )
            return user["id"]

        user_id = str(uuid4())
        connection.execute(
            "INSERT INTO users (id, username, email, google_sub, display_name, avatar_url) VALUES (?, ?, ?, ?, ?, ?)",
            (user_id, email, email, google_sub, name, picture),
        )
        create_organization(connection, user_id, f"{name or email}'s workspace")
        return user_id


def public_user(row: sqlite3.Row) -> dict[str, str | None]:
    return {
        "userId": row["id"],
        "username": row["username"],
        "name": row["display_name"] or row["username"],
        "email": row["email"],
        "avatarUrl": row["avatar_url"],
    }


def get_profile(user_id: str) -> dict[str, str | None] | None:
    with closing(connect_database()) as connection:
        user = connection.execute(
            "SELECT id, username, email, display_name, avatar_url FROM users WHERE id = ?", (user_id,)
        ).fetchone()
    return public_user(user) if user else None
