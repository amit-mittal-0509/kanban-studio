"""Back up or restore the app database with SQLite's online backup API, which copies a
consistent snapshot while the app keeps running.

Usage: python -m app.backup backup <file> | restore <file>"""

import sqlite3
import sys
from contextlib import closing
from pathlib import Path

from app.database import MIGRATIONS, connect_database, initialize_database


class BackupError(Exception):
    pass


def backup(target: Path) -> None:
    if target.exists():
        raise BackupError(f"{target} already exists")
    with closing(connect_database()) as source, closing(sqlite3.connect(target)) as destination:
        source.backup(destination)


def restore(source_file: Path) -> None:
    """Replace the live database with a backup, then apply any migrations newer than the backup."""
    try:
        with closing(sqlite3.connect(f"file:{source_file.as_posix()}?mode=ro", uri=True)) as source:
            if source.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise BackupError(f"{source_file} failed the SQLite integrity check")
            version = source.execute("PRAGMA user_version").fetchone()[0]
            if not 1 <= version <= len(MIGRATIONS):
                raise BackupError(f"{source_file} has schema version {version}; this app supports 1 to {len(MIGRATIONS)}")
            with closing(connect_database()) as destination:
                source.backup(destination)
    except sqlite3.DatabaseError as error:
        raise BackupError(f"{source_file} is not a readable SQLite database: {error}") from error
    initialize_database()


if __name__ == "__main__":
    commands = {"backup": backup, "restore": restore}
    if len(sys.argv) != 3 or sys.argv[1] not in commands:
        sys.exit(__doc__.splitlines()[-1])
    try:
        commands[sys.argv[1]](Path(sys.argv[2]))
    except BackupError as error:
        sys.exit(f"Error: {error}")
    print(f"{sys.argv[1].capitalize()} complete: {sys.argv[2]}")
