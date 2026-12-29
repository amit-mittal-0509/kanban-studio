import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from app.boards import get_board
from app.database import MIGRATIONS, initialize_database
from tests.helpers import AppTestCase, card


class BoardApiTests(AppTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.sign_in()

    def test_default_board_requires_sign_in(self) -> None:
        self.assertTrue(self.database_file.exists())
        self.assertEqual(self.new_client().get("/api/boards/board-user").status_code, 401)

        board = self.board()
        self.assertEqual((board["id"], board["organizationId"], board["name"], board["role"]),
                         ("board-user", "org-user", "My board", "admin"))
        self.assertEqual(
            [column["title"] for column in board["columns"]],
            ["Backlog", "Selected for Development", "In Progress", "Done"],
        )
        self.assertEqual(board["cards"], [])

    def test_board_changes_persist_and_preserve_order(self) -> None:
        def change(update: dict) -> None:
            update["columns"][0]["title"] = "To do"
            update["columns"].append({"id": "qa", "title": "QA", "position": 4})
            update["cards"] = [card("card-1", "in-progress", "Ship the change", 0, "Confirm the release.",
                                    priority="high", dueDate="2027-01-15", assigneeId="user")]
        self.save(change)

        saved = self.board()
        self.assertEqual(saved["columns"][0]["title"], "To do")
        self.assertEqual(saved["columns"][-1]["id"], "qa")
        self.assertEqual(saved["cards"], [card("card-1", "in-progress", "Ship the change", 0, "Confirm the release.",
                                               priority="high", dueDate="2027-01-15", assigneeId="user")])

    def test_card_fields_are_validated(self) -> None:
        cases = {
            "unknown priority": {"priority": "critical"},
            "bad date": {"dueDate": "next week"},
            "assignee outside the organization": {"assigneeId": "nobody"},
        }
        for name, fields in cases.items():
            with self.subTest(name):
                response = self.put_board(lambda update: update.update(cards=[card("c", "backlog", "Task", 0, **fields)]))
                self.assertEqual(response.status_code, 422, response.text)

    def test_rejects_invalid_card_column(self) -> None:
        response = self.put_board(lambda update: update.update(cards=[card("card-1", "not-on-this-board", "Invalid", 0)]))
        self.assertEqual(response.status_code, 422)

    def test_nonempty_column_cannot_be_deleted(self) -> None:
        self.save(lambda update: update.update(cards=[card("card-1", "backlog", "Keep this task", 0)]))

        def delete_backlog(update: dict) -> None:
            update["columns"] = update["columns"][1:]
            for position, column in enumerate(update["columns"]):
                column["position"] = position
            update["cards"] = []
        response = self.put_board(delete_backlog)

        self.assertEqual(response.status_code, 409)
        self.assertIn("still contains cards", response.json()["detail"])
        self.assertEqual(len(self.board()["columns"]), 4)
        self.assertEqual(self.board()["cards"][0]["title"], "Keep this task")

    def test_moves_and_reorders_keep_rows_in_place(self) -> None:
        self.save(lambda update: update.update(cards=[card("a", "backlog", "A", 0), card("b", "backlog", "B", 1)]))
        with closing(sqlite3.connect(self.database_file)) as connection:
            rowids = dict(connection.execute("SELECT id, rowid FROM cards"))

        def swap_and_reorder(update: dict) -> None:
            update["columns"].reverse()
            for position, column in enumerate(update["columns"]):
                column["position"] = position
            update["cards"] = [card("b", "backlog", "B", 0), card("a", "done", "A", 0)]
        self.save(swap_and_reorder)

        saved = self.board()
        self.assertEqual([column["id"] for column in saved["columns"]][0], "done")
        self.assertEqual([(item["id"], item["columnId"], item["position"]) for item in saved["cards"]],
                         [("a", "done", 0), ("b", "backlog", 0)])
        with closing(sqlite3.connect(self.database_file)) as connection:
            self.assertEqual(dict(connection.execute("SELECT id, rowid FROM cards")), rowids)

    def test_save_increments_version_and_rejects_stale_version(self) -> None:
        update = {**self.board()}
        self.assertEqual(update["version"], 0)
        self.save(lambda body: body["columns"][0].update(title="First save"))

        stale = {"version": 0, "columns": update["columns"], "cards": []}
        stale["columns"][0]["title"] = "Stale save"
        response = self.client.put("/api/boards/board-user", json=stale)
        self.assertEqual(response.status_code, 412)
        self.assertIn("changed elsewhere", response.json()["detail"])
        saved = self.board()
        self.assertEqual((saved["version"], saved["columns"][0]["title"]), (1, "First save"))

    def test_sequential_saves_with_returned_version_succeed(self) -> None:
        for title in ("One", "Two", "Three"):
            self.save(lambda update, title=title: update["columns"][0].update(title=title))
        board = self.board()
        self.assertEqual((board["version"], board["columns"][0]["title"]), (3, "Three"))

    def test_save_requires_version(self) -> None:
        response = self.put_board(lambda update: update.pop("version"))
        self.assertEqual(response.status_code, 422)


class MigrationTests(unittest.TestCase):
    def test_upgrades_version_1_database_and_keeps_data(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "v1.sqlite3"
            with closing(sqlite3.connect(path)) as connection, connection:
                for statement in MIGRATIONS[0]:
                    connection.execute(statement)
                connection.execute("PRAGMA user_version = 1")
                connection.execute("INSERT INTO users VALUES ('user', 'user')")
                connection.execute("INSERT INTO boards VALUES ('board-user', 'user')")
                connection.execute("""INSERT INTO "columns" VALUES ('todo', 'board-user', 'To do', 0)""")
                connection.execute("INSERT INTO cards VALUES ('card-1', 'todo', 'Keep me', '', 0)")

            with patch.dict(os.environ, {"DATABASE_PATH": str(path)}):
                initialize_database()
                initialize_database()
                board = get_board("board-user")

            assert board is not None
            self.assertEqual((board["organizationId"], board["version"]), ("org-user", 0))
            self.assertEqual([column["id"] for column in board["columns"]], ["todo"])
            self.assertEqual(board["cards"], [card("card-1", "todo", "Keep me", 0)])
            with closing(sqlite3.connect(path)) as connection:
                self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], len(MIGRATIONS))
                self.assertEqual(connection.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_version_7_users_each_get_a_workspace_with_their_board(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "v7.sqlite3"
            with closing(sqlite3.connect(path)) as connection, connection:
                for statements in MIGRATIONS[:7]:
                    for statement in statements:
                        connection.execute(statement)
                connection.execute("PRAGMA user_version = 7")
                connection.execute("INSERT INTO users (id, username, display_name) VALUES ('g1', 'ada@example.com', 'Ada')")
                connection.execute("INSERT INTO boards VALUES ('board-g1', 'g1', 3)")
                connection.execute("""INSERT INTO "columns" VALUES ('c1', 'board-g1', 'Doing', 0)""")
                connection.execute("INSERT INTO board_events (board_id, board_version, actor_user_id, source, action, entity_type, entity_id, details, created_at) VALUES ('board-g1', 3, 'g1', 'user', 'column_added', 'column', 'c1', '{}', '')")

            with patch.dict(os.environ, {"DATABASE_PATH": str(path)}):
                initialize_database()
                board = get_board("board-g1")
            with closing(sqlite3.connect(path)) as connection:
                self.assertEqual(connection.execute("SELECT name FROM organizations WHERE id = 'org-g1'").fetchone(), ("Ada's workspace",))
                self.assertEqual(connection.execute("SELECT role FROM memberships WHERE user_id = 'g1'").fetchall(), [("admin",)])
                self.assertEqual(connection.execute("SELECT COUNT(*) FROM board_events").fetchone(), (1,))
            assert board is not None
            self.assertEqual((board["organizationId"], board["version"], board["columns"][0]["title"]), ("org-g1", 3, "Doing"))


if __name__ == "__main__":
    unittest.main()
