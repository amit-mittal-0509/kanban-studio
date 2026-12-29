import sqlite3
import unittest
from contextlib import closing

from tests.helpers import AppTestCase, card, editable


class BoardEventTests(AppTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.sign_in()

    def events(self, **params) -> list[dict]:
        response = self.client.get("/api/boards/board-user/events", params=params)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["events"]

    def actions(self) -> list[tuple[str, str, dict]]:
        return [(event["action"], event["entityId"], event["details"]) for event in reversed(self.events())]

    def event_count(self) -> int:
        with closing(sqlite3.connect(self.database_file)) as connection:
            return connection.execute("SELECT COUNT(*) FROM board_events").fetchone()[0]

    def add_cards(self, board: dict) -> None:
        board["cards"] = [card("a", "backlog", "Write spec", 0), card("b", "backlog", "Review spec", 1)]

    def test_each_card_change_is_recorded(self) -> None:
        self.save(self.add_cards)
        self.assertEqual(self.actions(), [
            ("card_created", "a", {"title": "Write spec", "column": "Backlog"}),
            ("card_created", "b", {"title": "Review spec", "column": "Backlog"}),
        ])

        def edit_and_move(board: dict) -> None:
            board["cards"] = [card("b", "backlog", "Review spec", 0), card("a", "done", "Write the spec", 0, "Draft")]
        self.save(edit_and_move)
        self.assertEqual(self.actions()[2:], [
            ("card_updated", "a", {"title": "Write the spec", "changes": {
                "title": {"from": "Write spec", "to": "Write the spec"}, "details": {"from": "", "to": "Draft"},
            }}),
            ("card_moved", "a", {"title": "Write the spec", "from": "Backlog", "to": "Done"}),
        ])

        self.save(lambda board: board.update(cards=[card("a", "done", "Write the spec", 0, "Draft")]))
        self.assertEqual(self.actions()[-1], ("card_deleted", "b", {"title": "Review spec"}))

    def test_reordering_cards_in_a_column_is_one_event(self) -> None:
        self.save(self.add_cards)
        self.save(lambda board: board.update(cards=[card("b", "backlog", "Review spec", 0), card("a", "backlog", "Write spec", 1)]))
        self.assertEqual(self.actions()[2:], [("cards_reordered", "backlog", {"column": "Backlog"})])

    def test_each_column_change_is_recorded(self) -> None:
        def change(board: dict) -> None:
            columns = board["columns"]
            columns[0]["title"] = "To do"
            columns[:] = [columns[1], columns[0], columns[2], {"id": "qa", "title": "QA", "position": 0}]
            for position, column in enumerate(columns):
                column["position"] = position
        self.save(change)
        self.assertEqual(self.actions(), [
            ("column_renamed", "backlog", {"from": "Backlog", "to": "To do"}),
            ("column_added", "qa", {"title": "QA"}),
            ("column_deleted", "done", {"title": "Done"}),
            ("columns_reordered", "board-user", {"order": ["Selected for Development", "To do", "In Progress", "QA"]}),
        ])

    def test_deleting_a_column_alone_is_not_a_reorder(self) -> None:
        def delete_first(board: dict) -> None:
            board["columns"] = board["columns"][1:]
            for position, column in enumerate(board["columns"]):
                column["position"] = position
        self.save(delete_first)
        self.assertEqual([action for action, _, _ in self.actions()], ["column_deleted"])

    def test_card_field_changes_record_readable_values(self) -> None:
        self.save(self.add_cards)
        self.save(lambda board: board.update(cards=[
            card("a", "backlog", "Write spec", 0, assigneeId="user", priority="urgent", dueDate="2027-02-01"),
            card("b", "backlog", "Review spec", 1),
        ]))
        self.assertEqual(self.actions()[-1], ("card_updated", "a", {"title": "Write spec", "changes": {
            "assigneeId": {"from": None, "to": "user"},
            "priority": {"from": "medium", "to": "urgent"},
            "dueDate": {"from": None, "to": "2027-02-01"},
        }}))

    def test_events_record_version_actor_source_and_time(self) -> None:
        self.save(lambda board: board["columns"][0].update(title="Mine"))
        self.save(lambda board: board["columns"][0].update(title="AI"), source="ai")
        newest, oldest = self.events()
        self.assertEqual((oldest["source"], oldest["boardVersion"], oldest["actorUserId"], oldest["actorName"]),
                         ("user", 1, "user", "user"))
        self.assertEqual((newest["source"], newest["boardVersion"]), ("ai", 2))
        self.assertRegex(newest["createdAt"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$")
        response = self.client.put("/api/boards/board-user?source=robot", json=editable(self.board()))
        self.assertEqual(response.status_code, 422)

    def test_unchanged_save_records_nothing(self) -> None:
        self.save(lambda board: None)
        self.assertEqual(self.events(), [])

    def test_failed_saves_record_nothing(self) -> None:
        self.save(self.add_cards)
        before = self.event_count()
        update = editable(self.board())

        stale = {**update, "version": 0, "cards": []}
        self.assertEqual(self.client.put("/api/boards/board-user", json=stale).status_code, 412)
        columns = [{**column, "position": position} for position, column in enumerate(update["columns"][1:])]
        nonempty = {**update, "columns": columns, "cards": []}
        self.assertEqual(self.client.put("/api/boards/board-user", json=nonempty).status_code, 409)
        invalid = {**update, "cards": [card("a", "backlog", "x", 5)]}
        self.assertEqual(self.client.put("/api/boards/board-user", json=invalid).status_code, 422)

        self.assertEqual(self.event_count(), before)

    def test_events_cannot_be_changed_or_deleted(self) -> None:
        self.save(self.add_cards)
        with closing(sqlite3.connect(self.database_file)) as connection:
            for statement in ("UPDATE board_events SET action = 'x'", "DELETE FROM board_events"):
                with self.subTest(statement), self.assertRaisesRegex(sqlite3.IntegrityError, "append-only"):
                    connection.execute(statement)
        self.assertEqual(self.event_count(), 2)

    def test_events_are_newest_first_limited_and_private(self) -> None:
        for title in ("One", "Two", "Three"):
            self.save(lambda board, title=title: board["columns"][0].update(title=title))
        self.assertEqual([event["details"]["to"] for event in self.events(limit=2)], ["Three", "Two"])
        self.assertEqual(self.client.get("/api/boards/board-user/events?limit=0").status_code, 422)
        self.assertEqual(self.new_client().get("/api/boards/board-user/events").status_code, 401)

        stranger = self.new_client()
        self.sign_up("stranger", stranger)
        self.assertEqual(stranger.get("/api/boards/board-user/events").status_code, 404)
        other_board = self.first_board(stranger)
        self.save(lambda board: board["columns"][0].update(title="Theirs"), other_board, stranger)
        self.assertEqual(len(self.events()), 3)
        self.assertEqual(self.client.get(f"/api/boards/{other_board}/events").status_code, 404)


if __name__ == "__main__":
    unittest.main()
