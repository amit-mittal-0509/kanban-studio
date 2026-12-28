import os
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Any
from uuid import uuid4

from app.passwords import hash_password

DEFAULT_COLUMNS = [
    ("backlog", "Backlog"),
    ("selected-for-development", "Selected for Development"),
    ("in-progress", "In Progress"),
    ("done", "Done"),
]


class BoardNotFoundError(Exception):
    pass


class BoardIdentityError(Exception):
    pass


class BoardVersionError(Exception):
    pass


class NonEmptyColumnError(Exception):
    def __init__(self, column_id: str) -> None:
        self.column_id = column_id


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
]


def migrate(connection: sqlite3.Connection) -> None:
    current = connection.execute("PRAGMA user_version").fetchone()[0]
    for version, statements in enumerate(MIGRATIONS[current:], start=current + 1):
        for statement in statements:
            connection.execute(statement)
        connection.execute(f"PRAGMA user_version = {version}")


def initialize_database() -> None:
    with closing(connect_database()) as connection, connection:
        # sqlite3 does not open implicit transactions for DDL, so begin explicitly
        # to make the migrations and seeding atomic.
        connection.execute("BEGIN IMMEDIATE")
        migrate(connection)
        _seed_default_board(connection)


def _seed_default_board(connection: sqlite3.Connection) -> None:
    connection.execute(
        "INSERT OR IGNORE INTO users (id, username) VALUES (?, ?)",
        ("user", "user"),
    )
    stored_hash = connection.execute(
        "SELECT password_hash FROM users WHERE id = ?", ("user",)
    ).fetchone()["password_hash"]
    if stored_hash is None:
        connection.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?", (hash_password("password"), "user")
        )
    connection.execute(
        "INSERT OR IGNORE INTO boards (id, user_id) VALUES (?, ?)",
        ("board-user", "user"),
    )
    board_id = connection.execute(
        "SELECT id FROM boards WHERE user_id = ?", ("user",)
    ).fetchone()["id"]
    column_count = connection.execute(
        'SELECT COUNT(*) FROM "columns" WHERE board_id = ?', (board_id,)
    ).fetchone()[0]
    if column_count == 0:
        _insert_default_columns(connection, board_id, [column_id for column_id, _ in DEFAULT_COLUMNS])


def _insert_default_columns(connection: sqlite3.Connection, board_id: str, column_ids: list[str]) -> None:
    connection.executemany(
        'INSERT INTO "columns" (id, board_id, title, position) VALUES (?, ?, ?, ?)',
        [
            (column_id, board_id, title, position)
            for position, (column_id, (_, title)) in enumerate(zip(column_ids, DEFAULT_COLUMNS))
        ],
    )


def find_or_create_google_user(google_sub: str, email: str, name: str | None, picture: str | None) -> str:
    """Return the user id for a Google account, creating the user and a default board on first sign-in.
    Email, name, and photo are refreshed on every sign-in."""
    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        user = connection.execute("SELECT id FROM users WHERE google_sub = ?", (google_sub,)).fetchone()
        if user is not None:
            connection.execute(
                "UPDATE users SET email = ?, display_name = ?, avatar_url = ? WHERE id = ?",
                (email, name, picture, user["id"]),
            )
            return user["id"]

        # Column ids are global primary keys, so every new board needs its own.
        user_id, board_id = str(uuid4()), str(uuid4())
        connection.execute(
            "INSERT INTO users (id, username, email, google_sub, display_name, avatar_url) VALUES (?, ?, ?, ?, ?, ?)",
            (user_id, email, email, google_sub, name, picture),
        )
        connection.execute("INSERT INTO boards (id, user_id) VALUES (?, ?)", (board_id, user_id))
        _insert_default_columns(connection, board_id, [str(uuid4()) for _ in DEFAULT_COLUMNS])
        return user_id


def get_profile(user_id: str) -> dict[str, str | None] | None:
    with closing(connect_database()) as connection:
        user = connection.execute(
            "SELECT id, username, email, display_name, avatar_url FROM users WHERE id = ?", (user_id,)
        ).fetchone()
    if user is None:
        return None
    return {
        "userId": user["id"],
        "username": user["username"],
        "name": user["display_name"] or user["username"],
        "email": user["email"],
        "avatarUrl": user["avatar_url"],
    }


def get_board(user_id: str) -> dict[str, Any] | None:
    with closing(connect_database()) as connection, connection:
        user = connection.execute(
            "SELECT id, username FROM users WHERE id = ?", (user_id,)
        ).fetchone()
        if user is None:
            return None
        board = connection.execute(
            "SELECT id, version FROM boards WHERE user_id = ?", (user_id,)
        ).fetchone()
        if board is None:
            return None

        columns = connection.execute(
            'SELECT id, title, position FROM "columns" WHERE board_id = ? ORDER BY position',
            (board["id"],),
        ).fetchall()
        cards = connection.execute(
            """
            SELECT cards.id, cards.column_id, cards.title, cards.details, cards.position
            FROM cards
            JOIN "columns" ON "columns".id = cards.column_id
            WHERE "columns".board_id = ?
            ORDER BY "columns".position, cards.position
            """,
            (board["id"],),
        ).fetchall()
        return {
            "user": {"id": user["id"], "username": user["username"]},
            "board": {
                "id": board["id"],
                "userId": user["id"],
                "version": board["version"],
                "columns": [dict(column) for column in columns],
                "cards": [
                    {
                        "id": card["id"],
                        "columnId": card["column_id"],
                        "title": card["title"],
                        "details": card["details"],
                        "position": card["position"],
                    }
                    for card in cards
                ],
            },
        }


def replace_board(user_id: str, board: dict[str, Any]) -> None:
    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        current_board = connection.execute(
            "SELECT id, version FROM boards WHERE user_id = ?", (user_id,)
        ).fetchone()
        if current_board is None:
            raise BoardNotFoundError
        if board["id"] != current_board["id"]:
            raise BoardIdentityError
        if board["version"] != current_board["version"]:
            raise BoardVersionError
        connection.execute(
            "UPDATE boards SET version = version + 1 WHERE id = ?", (current_board["id"],)
        )

        current_columns = connection.execute(
            'SELECT id FROM "columns" WHERE board_id = ?', (current_board["id"],)
        ).fetchall()
        next_column_ids = {column["id"] for column in board["columns"]}
        for column in current_columns:
            if column["id"] in next_column_ids:
                continue
            cards = connection.execute(
                "SELECT COUNT(*) FROM cards WHERE column_id = ?", (column["id"],)
            ).fetchone()[0]
            if cards:
                raise NonEmptyColumnError(column["id"])

        connection.execute(
            'DELETE FROM cards WHERE column_id IN (SELECT id FROM "columns" WHERE board_id = ?)',
            (current_board["id"],),
        )
        connection.execute('DELETE FROM "columns" WHERE board_id = ?', (current_board["id"],))
        connection.executemany(
            'INSERT INTO "columns" (id, board_id, title, position) VALUES (?, ?, ?, ?)',
            [
                (column["id"], current_board["id"], column["title"], column["position"])
                for column in board["columns"]
            ],
        )
        connection.executemany(
            "INSERT INTO cards (id, column_id, title, details, position) VALUES (?, ?, ?, ?, ?)",
            [
                (
                    card["id"],
                    card["columnId"],
                    card["title"],
                    card["details"],
                    card["position"],
                )
                for card in board["cards"]
            ],
        )
