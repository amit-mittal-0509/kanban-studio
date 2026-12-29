"""Organizations, memberships and roles, boards per organization, and card comments."""

import sqlite3
from contextlib import closing
from typing import Any, Literal

from app.boards import record_event
from app.database import connect_database, create_board, create_organization, now, public_user

Role = Literal["admin", "member", "viewer"]
# Roles in increasing order of permission: viewers read, members also edit boards and comment,
# admins also manage members, boards, and the organization.
ROLE_RANK = {"viewer": 0, "member": 1, "admin": 2}


class NotFoundError(Exception):
    pass


class ConflictError(Exception):
    pass


def has_role(role: str | None, minimum: Role) -> bool:
    return role is not None and ROLE_RANK[role] >= ROLE_RANK[minimum]


def organization_role(user_id: str, organization_id: str) -> str | None:
    with closing(connect_database()) as connection:
        row = connection.execute(
            "SELECT role FROM memberships WHERE organization_id = ? AND user_id = ?", (organization_id, user_id)
        ).fetchone()
    return row["role"] if row else None


def board_role(user_id: str, board_id: str) -> tuple[str, str] | None:
    """(organization id, role) for an active board the user can see, else None."""
    with closing(connect_database()) as connection:
        row = connection.execute(
            """SELECT boards.organization_id, memberships.role FROM boards
               JOIN memberships ON memberships.organization_id = boards.organization_id
               WHERE boards.id = ? AND boards.archived_at IS NULL AND memberships.user_id = ?""",
            (board_id, user_id),
        ).fetchone()
    return (row["organization_id"], row["role"]) if row else None


def list_organizations(user_id: str) -> list[dict[str, Any]]:
    with closing(connect_database()) as connection:
        rows = connection.execute(
            """SELECT organizations.id, organizations.name, memberships.role FROM organizations
               JOIN memberships ON memberships.organization_id = organizations.id
               WHERE memberships.user_id = ? ORDER BY memberships.rowid""",
            (user_id,),
        ).fetchall()
    return [dict(row) for row in rows]


def add_organization(user_id: str, name: str) -> dict[str, Any]:
    with closing(connect_database()) as connection, connection:
        organization_id = create_organization(connection, user_id, name)
    return {"id": organization_id, "name": name, "role": "admin"}


def rename_organization(organization_id: str, name: str) -> None:
    with closing(connect_database()) as connection, connection:
        connection.execute("UPDATE organizations SET name = ? WHERE id = ?", (name, organization_id))


def list_members(organization_id: str) -> list[dict[str, Any]]:
    with closing(connect_database()) as connection:
        rows = connection.execute(
            """SELECT users.id, users.username, users.email, users.display_name, users.avatar_url, memberships.role
               FROM memberships JOIN users ON users.id = memberships.user_id
               WHERE memberships.organization_id = ?
               ORDER BY coalesce(users.display_name, users.username) COLLATE NOCASE""",
            (organization_id,),
        ).fetchall()
    return [{**public_user(row), "role": row["role"]} for row in rows]


def member_names(organization_id: str) -> dict[str, str]:
    return {member["userId"]: member["name"] for member in list_members(organization_id)}


def add_member(organization_id: str, identifier: str, role: Role) -> dict[str, Any]:
    """Add an existing user, found by username or email. Raises NotFoundError or ConflictError."""
    with closing(connect_database()) as connection, connection:
        user = connection.execute(
            "SELECT * FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?)", (identifier, identifier)
        ).fetchone()
        if user is None:
            raise NotFoundError("No user with that username or email. They need to sign up first.")
        try:
            connection.execute("INSERT INTO memberships VALUES (?, ?, ?)", (organization_id, user["id"], role))
        except sqlite3.IntegrityError as error:
            raise ConflictError("That user is already a member.") from error
    return {**public_user(user), "role": role}


def _keep_an_admin(connection: sqlite3.Connection, organization_id: str, user_id: str) -> None:
    admins = connection.execute(
        "SELECT user_id FROM memberships WHERE organization_id = ? AND role = 'admin'", (organization_id,)
    ).fetchall()
    if [row["user_id"] for row in admins] == [user_id]:
        raise ConflictError("An organization needs at least one admin.")


def change_role(organization_id: str, user_id: str, role: Role) -> None:
    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        current = connection.execute(
            "SELECT role FROM memberships WHERE organization_id = ? AND user_id = ?", (organization_id, user_id)
        ).fetchone()
        if current is None:
            raise NotFoundError("Not a member.")
        if current["role"] == "admin" and role != "admin":
            _keep_an_admin(connection, organization_id, user_id)
        connection.execute(
            "UPDATE memberships SET role = ? WHERE organization_id = ? AND user_id = ?", (role, organization_id, user_id)
        )


def remove_member(organization_id: str, user_id: str) -> None:
    """Remove a member and unassign them from the organization's cards."""
    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        current = connection.execute(
            "SELECT role FROM memberships WHERE organization_id = ? AND user_id = ?", (organization_id, user_id)
        ).fetchone()
        if current is None:
            raise NotFoundError("Not a member.")
        if current["role"] == "admin":
            _keep_an_admin(connection, organization_id, user_id)
        connection.execute("DELETE FROM memberships WHERE organization_id = ? AND user_id = ?", (organization_id, user_id))
        connection.execute(
            """UPDATE cards SET assignee_id = NULL WHERE assignee_id = ? AND column_id IN (
                   SELECT "columns".id FROM "columns" JOIN boards ON boards.id = "columns".board_id
                   WHERE boards.organization_id = ?)""",
            (user_id, organization_id),
        )


def list_boards(organization_id: str) -> list[dict[str, Any]]:
    with closing(connect_database()) as connection:
        rows = connection.execute(
            """SELECT id, name FROM boards WHERE organization_id = ? AND archived_at IS NULL
               ORDER BY rowid""",
            (organization_id,),
        ).fetchall()
    return [dict(row) for row in rows]


def add_board(organization_id: str, name: str) -> dict[str, Any]:
    with closing(connect_database()) as connection, connection:
        board_id = create_board(connection, organization_id, name)
    return {"id": board_id, "name": name}


def rename_board(board_id: str, name: str) -> None:
    with closing(connect_database()) as connection, connection:
        connection.execute("UPDATE boards SET name = ? WHERE id = ?", (name, board_id))


def archive_board(board_id: str) -> None:
    """Boards are archived, not deleted, because their activity log is append-only."""
    with closing(connect_database()) as connection, connection:
        connection.execute("UPDATE boards SET archived_at = ? WHERE id = ?", (now(), board_id))


def _card_on_board(connection: sqlite3.Connection, board_id: str, card_id: str) -> sqlite3.Row:
    card = connection.execute(
        """SELECT cards.id, cards.title FROM cards JOIN "columns" ON "columns".id = cards.column_id
           WHERE cards.id = ? AND "columns".board_id = ?""",
        (card_id, board_id),
    ).fetchone()
    if card is None:
        raise NotFoundError("Card not found.")
    return card


def _comment(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "cardId": row["card_id"],
        "body": row["body"],
        "createdAt": row["created_at"],
        "author": {"userId": row["author_id"], "name": row["author_name"], "avatarUrl": row["avatar_url"]},
    }


_COMMENT_SELECT = """SELECT comments.*, coalesce(users.display_name, users.username) AS author_name, users.avatar_url
                     FROM comments JOIN users ON users.id = comments.author_id"""


def list_comments(board_id: str, card_id: str) -> list[dict[str, Any]]:
    with closing(connect_database()) as connection:
        _card_on_board(connection, board_id, card_id)
        rows = connection.execute(f"{_COMMENT_SELECT} WHERE comments.card_id = ? ORDER BY comments.id", (card_id,)).fetchall()
    return [_comment(row) for row in rows]


def add_comment(board_id: str, card_id: str, author_id: str, body: str) -> dict[str, Any]:
    """Add a comment and record it in the board's activity log, in one transaction."""
    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        card = _card_on_board(connection, board_id, card_id)
        comment_id = connection.execute(
            "INSERT INTO comments (card_id, author_id, body, created_at) VALUES (?, ?, ?, ?)",
            (card_id, author_id, body, now()),
        ).lastrowid
        version = connection.execute("SELECT version FROM boards WHERE id = ?", (board_id,)).fetchone()["version"]
        excerpt = body if len(body) <= 80 else body[:79] + "…"
        record_event(connection, board_id, version, author_id, "user", "comment_added", "card", card_id,
                     {"title": card["title"], "excerpt": excerpt})
        row = connection.execute(f"{_COMMENT_SELECT} WHERE comments.id = ?", (comment_id,)).fetchone()
    return _comment(row)


def comment_author(board_id: str, comment_id: int) -> str:
    """The author of a comment on this board. Raises NotFoundError."""
    with closing(connect_database()) as connection:
        row = connection.execute(
            """SELECT comments.author_id FROM comments JOIN cards ON cards.id = comments.card_id
               JOIN "columns" ON "columns".id = cards.column_id
               WHERE comments.id = ? AND "columns".board_id = ?""",
            (comment_id, board_id),
        ).fetchone()
    if row is None:
        raise NotFoundError("Comment not found.")
    return row["author_id"]


def delete_comment(comment_id: int) -> None:
    with closing(connect_database()) as connection, connection:
        connection.execute("DELETE FROM comments WHERE id = ?", (comment_id,))
