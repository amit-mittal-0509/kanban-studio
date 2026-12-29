import json
import unittest
from unittest.mock import patch

from app.ai_client import OpenRouterError
from tests.helpers import AppTestCase, editable


class AiProposalApiTests(AppTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.sign_in()

    def get_board(self) -> dict:
        return self.board()

    def test_returns_valid_proposal_without_persisting_it(self) -> None:
        before = self.get_board()

        async def model_reply(prompt: str) -> str:
            self.assertIn('"title": "Backlog"', prompt)
            self.assertIn("Prior assistant note", prompt)
            self.assertNotIn('"username"', prompt)
            return '{"assistantText":"I can add that task.","proposal":{"summary":"Add a task","operations":[{"type":"create_card","columnId":"backlog","title":"Prepare release","details":"Check the release notes."}]}}'

        with patch("app.ai_proposals.complete", model_reply):
            response = self.client.post(
                "/api/boards/board-user/ai/chat",
                json={"message": "Add a release task", "history": [{"role": "assistant", "content": "Prior assistant note"}]},
            )

        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertEqual(payload["assistantText"], "I can add that task.")
        operation = payload["proposal"]["operations"][0]
        self.assertEqual(operation["title"], "Prepare release")
        self.assertTrue(operation["id"])
        self.assertEqual(self.get_board(), before)

    def test_returns_normal_answer_without_proposal(self) -> None:
        async def model_reply(_: str) -> str:
            return '{"assistantText":"The board has four columns.","proposal":null}'

        with patch("app.ai_proposals.complete", model_reply):
            response = self.client.post("/api/boards/board-user/ai/chat", json={"message": "How many stages?"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {
            "assistantText": "The board has four columns.",
            "proposal": None,
        })

    def test_rejects_malformed_model_output(self) -> None:
        async def model_reply(_: str) -> str:
            return "This is not JSON"

        with patch("app.ai_proposals.complete", model_reply):
            response = self.client.post("/api/boards/board-user/ai/chat", json={"message": "Add a task"})

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["detail"], "The assistant returned an invalid proposal")

    def test_rejects_unknown_ids_and_nonempty_column_deletion(self) -> None:
        for operations in (
            [{"type": "move_card", "id": "unknown", "columnId": "done"}],
            [{"type": "delete_column", "columnId": "backlog"}],
        ):
            async def model_reply(_: str, operations=operations) -> str:
                return json.dumps({"assistantText": "Review this change.", "proposal": {"summary": "Change the board", "operations": operations}})

            if operations[0]["type"] == "delete_column":
                board = self.get_board()
                board["cards"] = [{"id": "card-in-backlog", "columnId": "backlog", "title": "Keep this card", "details": "", "position": 0}]
                self.assertEqual(self.client.put("/api/boards/board-user", json=editable(board)).status_code, 200)
            with patch("app.ai_proposals.complete", model_reply):
                response = self.client.post("/api/boards/board-user/ai/chat", json={"message": "Change the board"})
            self.assertEqual(response.status_code, 502)

    def test_allows_later_operations_on_a_moved_card(self) -> None:
        board = self.get_board()
        board["cards"] = [{"id": "card-1", "columnId": "backlog", "title": "Task", "details": "", "position": 0}]
        self.assertEqual(self.client.put("/api/boards/board-user", json=editable(board)).status_code, 200)

        async def model_reply(_: str) -> str:
            return json.dumps({"assistantText": "Done.", "proposal": {"summary": "Move and rename", "operations": [
                {"type": "move_card", "id": "card-1", "columnId": "done"},
                {"type": "update_card", "id": "card-1", "title": "Finished task"},
                {"type": "delete_column", "columnId": "backlog"},
            ]}})

        with patch("app.ai_proposals.complete", model_reply):
            response = self.client.post("/api/boards/board-user/ai/chat", json={"message": "Finish it"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(response.json()["proposal"]["operations"]), 3)

    def propose(self, operations: list[dict]):
        async def model_reply(_: str) -> str:
            return json.dumps({"assistantText": "Review this.", "proposal": {"summary": "Change", "operations": operations}})

        with patch("app.ai_proposals.complete", model_reply):
            return self.client.post("/api/boards/board-user/ai/chat", json={"message": "Change the board"})

    def test_later_operations_can_use_temporary_ids_of_new_items(self) -> None:
        board = self.get_board()
        board["cards"] = [{"id": "card-1", "columnId": "done", "title": "Ship release", "details": "", "position": 0}]
        self.assertEqual(self.client.put("/api/boards/board-user", json=editable(board)).status_code, 200)

        response = self.propose([
            {"type": "add_column", "id": "new-1", "title": "Archive"},
            {"type": "move_card", "id": "card-1", "columnId": "new-1"},
            {"type": "create_card", "id": "new-2", "columnId": "new-1", "title": "Release notes"},
            {"type": "update_card", "id": "new-2", "details": "Link the changelog."},
            {"type": "rename_column", "columnId": "new-1", "title": "Archived"},
        ])

        self.assertEqual(response.status_code, 200, response.text)
        add_column, move, create, update, rename = response.json()["proposal"]["operations"]
        column_id, card_id = add_column["id"], create["id"]
        self.assertNotIn(column_id, ("new-1", "Archive"))
        self.assertNotEqual(card_id, "new-2")
        self.assertEqual(move["columnId"], column_id)
        self.assertEqual(create["columnId"], column_id)
        self.assertEqual(update["id"], card_id)
        self.assertEqual(rename["columnId"], column_id)
        self.assertNotIn("new-", json.dumps(response.json()["proposal"]["operations"]))

    def test_partial_update_omits_unset_fields_so_the_save_is_valid(self) -> None:
        board = self.get_board()
        board["cards"] = [{"id": "card-1", "columnId": "backlog", "title": "Old", "details": "Keep me", "position": 0}]
        self.assertEqual(self.client.put("/api/boards/board-user", json=editable(board)).status_code, 200)

        response = self.propose([{"type": "update_card", "id": "card-1", "title": "New"}])

        self.assertEqual(response.status_code, 200, response.text)
        operation = response.json()["proposal"]["operations"][0]
        self.assertEqual(operation, {"type": "update_card", "id": "card-1", "title": "New"})
        # Apply it the way the browser does (every present field) and save.
        board = self.get_board()
        board["cards"][0].update({key: operation[key] for key in ("title", "details") if key in operation})
        self.assertEqual(self.client.put("/api/boards/board-user", json=editable(board)).status_code, 200)
        self.assertEqual(self.get_board()["cards"][0]["details"], "Keep me")

    def test_rejects_title_used_as_id_and_reused_temporary_ids(self) -> None:
        for operations in (
            [{"type": "add_column", "title": "Archive"}, {"type": "move_card", "id": "missing", "columnId": "Archive"}],
            [{"type": "add_column", "id": "backlog", "title": "Archive"}],
            [{"type": "add_column", "id": "new-1", "title": "A"}, {"type": "add_column", "id": "new-1", "title": "B"}],
        ):
            with self.subTest(operations=operations):
                self.assertEqual(self.propose(operations).status_code, 502)

    def test_provider_error_does_not_change_board(self) -> None:
        before = self.get_board()

        async def model_failure(_: str) -> str:
            raise OpenRouterError("OpenRouter returned HTTP 429")

        with patch("app.ai_proposals.complete", model_failure):
            response = self.client.post("/api/boards/board-user/ai/chat", json={"message": "Add a task"})

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["detail"], "OpenRouter returned HTTP 429")
        self.assertEqual(self.get_board(), before)

    def test_requires_auth_and_bounds_history(self) -> None:
        client = self.new_client()
        self.assertEqual(client.post("/api/boards/board-user/ai/chat", json={"message": "Hi"}).status_code, 401)
        response = self.client.post("/api/boards/board-user/ai/chat", json={
            "message": "Hi",
            "history": [{"role": "user", "content": "Hi"}] * 13,
        })
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
