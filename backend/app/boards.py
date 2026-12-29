import json
import sqlite3
from contextlib import closing
from typing import Any

from app.database import connect_database, now

# Added to every stored position before a save writes the new ones, so the unique
# (board, position) and (column, position) constraints never clash while rows move.
_POSITION_OFFSET = 1_000_000
CARD_FIELDS = ("title", "details", "assigneeId", "priority", "dueDate")


class BoardNotFoundError(Exception):
    pass


class BoardVersionError(Exception):
    pass


class NonEmptyColumnError(Exception):
    def __init__(self, column_id: str) -> None:
        self.column_id = column_id


def _read_board(connection: sqlite3.Connection, board_id: str) -> dict[str, Any]:
    columns = connection.execute(
        'SELECT id, title, position FROM "columns" WHERE board_id = ? ORDER BY position', (board_id,)
    ).fetchall()
    cards = connection.execute(
        """
        SELECT cards.id, cards.column_id AS columnId, cards.title, cards.details, cards.position,
               cards.assignee_id AS assigneeId, cards.priority, cards.due_date AS dueDate
        FROM cards JOIN "columns" ON "columns".id = cards.column_id
        WHERE "columns".board_id = ?
        ORDER BY "columns".position, cards.position
        """,
        (board_id,),
    ).fetchall()
    return {"columns": [dict(column) for column in columns], "cards": [dict(card) for card in cards]}


def get_board(board_id: str) -> dict[str, Any] | None:
    with closing(connect_database()) as connection:
        board = connection.execute(
            "SELECT id, organization_id, name, version FROM boards WHERE id = ? AND archived_at IS NULL", (board_id,)
        ).fetchone()
        if board is None:
            return None
        return {
            "id": board["id"],
            "organizationId": board["organization_id"],
            "name": board["name"],
            "version": board["version"],
            **_read_board(connection, board_id),
        }


def _ids_by_position(items: list[dict[str, Any]]) -> list[str]:
    return [item["id"] for item in sorted(items, key=lambda item: item["position"])]


def _order_changed(before: list[str], after: list[str]) -> bool:
    """True if the ids present in both lists are in a different relative order."""
    common = set(before) & set(after)
    return [id for id in before if id in common] != [id for id in after if id in common]


def diff_board(
    before: dict[str, Any], after: dict[str, Any], names: dict[str, str]
) -> list[tuple[str, str, str, dict[str, Any]]]:
    """Return (action, entity_type, entity_id, details) for each change between two boards.
    Details carry titles and assignee names, so an event stays readable after its card,
    column, or member is gone. names maps user ids to display names."""
    events: list[tuple[str, str, str, dict[str, Any]]] = []
    old_columns = {column["id"]: column for column in before["columns"]}
    new_columns = {column["id"]: column for column in after["columns"]}
    column_titles = {id: column["title"] for id, column in (old_columns | new_columns).items()}

    for column in after["columns"]:
        old = old_columns.get(column["id"])
        if old is None:
            events.append(("column_added", "column", column["id"], {"title": column["title"]}))
        elif old["title"] != column["title"]:
            events.append(("column_renamed", "column", column["id"], {"from": old["title"], "to": column["title"]}))
    for column in before["columns"]:
        if column["id"] not in new_columns:
            events.append(("column_deleted", "column", column["id"], {"title": column["title"]}))
    new_order = _ids_by_position(after["columns"])
    if _order_changed(_ids_by_position(before["columns"]), new_order):
        events.append(("columns_reordered", "board", after["id"], {"order": [column_titles[id] for id in new_order]}))

    def shown(field: str, value: Any) -> Any:
        return names.get(value, value) if field == "assigneeId" and value else value

    old_cards = {card["id"]: card for card in before["cards"]}
    new_card_ids = {card["id"] for card in after["cards"]}
    for card in after["cards"]:
        old = old_cards.get(card["id"])
        if old is None:
            events.append(("card_created", "card", card["id"], {"title": card["title"], "column": column_titles[card["columnId"]]}))
            continue
        changes = {
            field: {"from": shown(field, old[field]), "to": shown(field, card[field])}
            for field in CARD_FIELDS
            if old[field] != card[field]
        }
        if changes:
            events.append(("card_updated", "card", card["id"], {"title": card["title"], "changes": changes}))
        if old["columnId"] != card["columnId"]:
            events.append(("card_moved", "card", card["id"], {
                "title": card["title"], "from": column_titles[old["columnId"]], "to": column_titles[card["columnId"]],
            }))
    for card in before["cards"]:
        if card["id"] not in new_card_ids:
            events.append(("card_deleted", "card", card["id"], {"title": card["title"]}))
    for column in after["columns"]:
        old_order = _ids_by_position([card for card in before["cards"] if card["columnId"] == column["id"]])
        new_order = _ids_by_position([card for card in after["cards"] if card["columnId"] == column["id"]])
        if _order_changed(old_order, new_order):
            events.append(("cards_reordered", "column", column["id"], {"column": column["title"]}))
    return events


def record_event(
    connection: sqlite3.Connection, board_id: str, board_version: int, actor_id: str, source: str,
    action: str, entity_type: str, entity_id: str, details: dict[str, Any],
) -> None:
    connection.execute(
        """INSERT INTO board_events
           (board_id, board_version, actor_user_id, source, action, entity_type, entity_id, details, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (board_id, board_version, actor_id, source, action, entity_type, entity_id, json.dumps(details), now()),
    )


def replace_board(board_id: str, actor_id: str, board: dict[str, Any], names: dict[str, str], source: str = "user") -> None:
    """Save the board's columns and cards and, in the same transaction, record one event per change.
    Rows are updated in place, so a card keeps its comments. Ids new to this board are inserted, so an
    id that belongs to another board fails with sqlite3.IntegrityError instead of being taken over."""
    with closing(connect_database()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        current = connection.execute(
            "SELECT version FROM boards WHERE id = ? AND archived_at IS NULL", (board_id,)
        ).fetchone()
        if current is None:
            raise BoardNotFoundError
        if board["version"] != current["version"]:
            raise BoardVersionError
        version = current["version"] + 1
        connection.execute("UPDATE boards SET version = ? WHERE id = ?", (version, board_id))

        before = _read_board(connection, board_id)
        next_column_ids = {column["id"] for column in board["columns"]}
        for card in before["cards"]:
            if card["columnId"] not in next_column_ids:
                raise NonEmptyColumnError(card["columnId"])

        old_column_ids = {column["id"] for column in before["columns"]}
        old_card_ids = {card["id"] for card in before["cards"]}
        connection.execute('UPDATE "columns" SET position = position + ? WHERE board_id = ?', (_POSITION_OFFSET, board_id))
        connection.execute(
            'UPDATE cards SET position = position + ? WHERE column_id IN (SELECT id FROM "columns" WHERE board_id = ?)',
            (_POSITION_OFFSET, board_id),
        )
        for column in board["columns"]:
            if column["id"] in old_column_ids:
                connection.execute(
                    'UPDATE "columns" SET title = ?, position = ? WHERE id = ?', (column["title"], column["position"], column["id"])
                )
            else:
                connection.execute(
                    'INSERT INTO "columns" (id, board_id, title, position) VALUES (?, ?, ?, ?)',
                    (column["id"], board_id, column["title"], column["position"]),
                )
        for card in board["cards"]:
            values = (card["columnId"], card["title"], card["details"], card["position"],
                      card["assigneeId"], card["priority"], card["dueDate"], card["id"])
            if card["id"] in old_card_ids:
                connection.execute(
                    """UPDATE cards SET column_id = ?, title = ?, details = ?, position = ?,
                       assignee_id = ?, priority = ?, due_date = ? WHERE id = ?""",
                    values,
                )
            else:
                connection.execute(
                    """INSERT INTO cards (column_id, title, details, position, assignee_id, priority, due_date, id)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                    values,
                )
        next_card_ids = {card["id"] for card in board["cards"]}
        connection.executemany("DELETE FROM cards WHERE id = ?", [(id,) for id in old_card_ids - next_card_ids])
        connection.executemany('DELETE FROM "columns" WHERE id = ?', [(id,) for id in old_column_ids - next_column_ids])

        for action, entity_type, entity_id, details in diff_board({"id": board_id, **before}, {**board, "id": board_id}, names):
            record_event(connection, board_id, version, actor_id, source, action, entity_type, entity_id, details)


def list_board_events(board_id: str, limit: int) -> list[dict[str, Any]]:
    """Newest first."""
    with closing(connect_database()) as connection:
        events = connection.execute(
            """
            SELECT board_events.*, coalesce(users.display_name, users.username) AS actor_name
            FROM board_events JOIN users ON users.id = board_events.actor_user_id
            WHERE board_events.board_id = ?
            ORDER BY board_events.id DESC LIMIT ?
            """,
            (board_id, limit),
        ).fetchall()
    return [
        {
            "id": event["id"],
            "boardVersion": event["board_version"],
            "actorUserId": event["actor_user_id"],
            "actorName": event["actor_name"],
            "source": event["source"],
            "action": event["action"],
            "entityType": event["entity_type"],
            "entityId": event["entity_id"],
            "details": json.loads(event["details"]),
            "createdAt": event["created_at"],
        }
        for event in events
    ]
