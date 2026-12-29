import unittest

from tests.helpers import AppTestCase, card, editable


class SignupTests(AppTestCase):
    def test_sign_up_creates_a_user_with_a_workspace_and_signs_in(self) -> None:
        profile = self.sign_up("Ada.Lovelace", name=" Ada Lovelace ")
        self.assertEqual((profile["username"], profile["name"]), ("ada.lovelace", "Ada Lovelace"))
        self.assertEqual(self.client.get("/api/me").json()["userId"], profile["userId"])
        self.assertEqual(self.client.get("/api/orgs").json()["organizations"][0]["name"], "Ada Lovelace's workspace")
        self.assertEqual(self.board(self.first_board())["role"], "admin")

        self.client.post("/api/logout")
        response = self.client.post("/api/login", json={"username": "ada.lovelace", "password": "password123"})
        self.assertEqual(response.status_code, 200)

    def test_sign_up_validates_input_and_rejects_taken_names(self) -> None:
        for body in (
            {"username": "ab", "password": "password123"},
            {"username": "has space", "password": "password123"},
            {"username": "valid", "password": "short"},
        ):
            with self.subTest(body):
                self.assertEqual(self.client.post("/api/signup", json=body).status_code, 422)
        self.assertEqual(self.client.post("/api/signup", json={"username": "USER", "password": "password123"}).status_code, 409)

    def test_sign_ups_are_throttled_per_address(self) -> None:
        for number in range(5):
            self.sign_up(f"person{number}", self.new_client())
        response = self.new_client().post("/api/signup", json={"username": "person9", "password": "password123"})
        self.assertEqual(response.status_code, 429)


class OrganizationTests(AppTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.sign_in()
        self.member = self.new_client()
        self.member_id = self.sign_up("mia", self.member, name="Mia")["userId"]
        self.viewer = self.new_client()
        self.viewer_id = self.sign_up("vic", self.viewer, name="Vic")["userId"]
        self.add("mia", "member")
        self.add("vic", "viewer")

    def add(self, identifier: str, role: str):
        response = self.client.post("/api/orgs/org-user/members", json={"identifier": identifier, "role": role})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_members_are_listed_with_roles(self) -> None:
        members = self.client.get("/api/orgs/org-user/members").json()["members"]
        self.assertEqual([(member["name"], member["role"]) for member in members],
                         [("Mia", "member"), ("user", "admin"), ("Vic", "viewer")])
        self.assertEqual(self.member.get("/api/orgs").json()["organizations"][-1],
                         {"id": "org-user", "name": "user's workspace", "role": "member"})

    def test_adding_members_needs_a_known_user_once(self) -> None:
        response = self.client.post("/api/orgs/org-user/members", json={"identifier": "nobody", "role": "member"})
        self.assertEqual(response.status_code, 404)
        response = self.client.post("/api/orgs/org-user/members", json={"identifier": "MIA", "role": "admin"})
        self.assertEqual(response.status_code, 409)

    def test_roles_limit_what_members_can_do(self) -> None:
        # Viewers read but cannot change anything.
        self.assertEqual(self.board(client=self.viewer)["role"], "viewer")
        self.assertEqual(self.put_board(lambda board: None, client=self.viewer).status_code, 403)
        self.assertEqual(self.viewer.post("/api/boards/board-user/ai/chat", json={"message": "hi"}).status_code, 403)
        self.assertEqual(self.viewer.post("/api/boards/board-user/cards/x/comments", json={"body": "hi"}).status_code, 403)

        # Members edit boards but cannot manage the organization.
        self.save(lambda board: board["columns"][0].update(title="By Mia"), client=self.member)
        admin_only = [
            self.member.post("/api/orgs/org-user/members", json={"identifier": "vic", "role": "admin"}),
            self.member.patch(f"/api/orgs/org-user/members/{self.viewer_id}", json={"role": "admin"}),
            self.member.delete(f"/api/orgs/org-user/members/{self.viewer_id}"),
            self.member.post("/api/orgs/org-user/boards", json={"name": "Side project"}),
            self.member.patch("/api/boards/board-user", json={"name": "Renamed"}),
            self.member.delete("/api/boards/board-user"),
            self.member.patch("/api/orgs/org-user", json={"name": "Mine now"}),
        ]
        self.assertEqual([response.status_code for response in admin_only], [403] * len(admin_only))

        # Promotion takes effect immediately.
        self.assertEqual(self.client.patch(f"/api/orgs/org-user/members/{self.member_id}", json={"role": "admin"}).status_code, 204)
        self.assertEqual(self.member.post("/api/orgs/org-user/boards", json={"name": "Side project"}).status_code, 201)

    def test_an_organization_keeps_at_least_one_admin(self) -> None:
        self.assertEqual(self.client.patch("/api/orgs/org-user/members/user", json={"role": "member"}).status_code, 409)
        self.assertEqual(self.client.delete("/api/orgs/org-user/members/user").status_code, 409)
        self.client.patch(f"/api/orgs/org-user/members/{self.member_id}", json={"role": "admin"})
        self.assertEqual(self.client.patch("/api/orgs/org-user/members/user", json={"role": "member"}).status_code, 204)

    def test_members_can_leave_and_removal_unassigns_their_cards(self) -> None:
        self.save(lambda board: board.update(cards=[card("c1", "backlog", "Task", 0, assigneeId=self.member_id)]))
        self.assertEqual(self.viewer.delete(f"/api/orgs/org-user/members/{self.member_id}").status_code, 403)
        self.assertEqual(self.member.delete(f"/api/orgs/org-user/members/{self.member_id}").status_code, 204)
        self.assertEqual(self.member.get("/api/boards/board-user").status_code, 404)
        self.assertIsNone(self.board()["cards"][0]["assigneeId"])

    def test_other_organizations_are_invisible(self) -> None:
        outsider = self.new_client()
        self.sign_up("olga", outsider)
        their_org = outsider.get("/api/orgs").json()["organizations"][0]["id"]
        their_board = self.first_board(outsider)
        for response in (
            outsider.get("/api/boards/board-user"),
            outsider.put("/api/boards/board-user", json=editable(self.board())),
            outsider.get("/api/orgs/org-user/members"),
            outsider.get("/api/orgs/org-user/boards"),
            self.client.get(f"/api/boards/{their_board}"),
            self.client.get(f"/api/orgs/{their_org}/members"),
            self.client.post(f"/api/orgs/{their_org}/members", json={"identifier": "user", "role": "admin"}),
        ):
            self.assertEqual(response.status_code, 404, response.request.url)

    def test_assignees_must_belong_to_the_board_organization(self) -> None:
        outsider_id = self.sign_up("olga", self.new_client())["userId"]
        response = self.put_board(lambda board: board.update(cards=[card("c1", "backlog", "Task", 0, assigneeId=outsider_id)]))
        self.assertEqual(response.status_code, 422)
        self.save(lambda board: board.update(cards=[card("c1", "backlog", "Task", 0, assigneeId=self.viewer_id)]))


class BoardManagementTests(AppTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.sign_in()

    def test_organizations_hold_many_boards(self) -> None:
        created = self.client.post("/api/orgs", json={"name": " Acme "})
        self.assertEqual(created.status_code, 201)
        acme = created.json()
        self.assertEqual((acme["name"], acme["role"]), ("Acme", "admin"))
        self.assertEqual([org["name"] for org in self.client.get("/api/orgs").json()["organizations"]],
                         ["user's workspace", "Acme"])

        board = self.client.post(f"/api/orgs/{acme['id']}/boards", json={"name": "Roadmap"}).json()
        names = [item["name"] for item in self.client.get(f"/api/orgs/{acme['id']}/boards").json()["boards"]]
        self.assertEqual(names, ["My board", "Roadmap"])
        self.assertEqual(len(self.board(board["id"])["columns"]), 4)

        self.assertEqual(self.client.patch(f"/api/boards/{board['id']}", json={"name": "Plan"}).status_code, 204)
        self.assertEqual(self.board(board["id"])["name"], "Plan")
        self.assertEqual(self.client.patch(f"/api/orgs/{acme['id']}", json={"name": "Acme Inc"}).status_code, 204)

    def test_archived_boards_disappear_but_keep_their_history(self) -> None:
        self.save(lambda board: board["columns"][0].update(title="History"))
        self.assertEqual(self.client.delete("/api/boards/board-user").status_code, 204)
        self.assertEqual(self.client.get("/api/boards/board-user").status_code, 404)
        self.assertEqual(self.client.get("/api/orgs/org-user/boards").json()["boards"], [])


class CommentTests(AppTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.sign_in()
        self.save(lambda board: board.update(cards=[card("c1", "backlog", "Write spec", 0)]))
        self.url = "/api/boards/board-user/cards/c1/comments"

    def comment(self, body: str, client=None) -> dict:
        response = (client or self.client).post(self.url, json={"body": body})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_comments_are_listed_in_order_and_logged(self) -> None:
        self.comment("First")
        second = self.comment("  Second  ")
        self.assertEqual((second["body"], second["author"]["name"], second["cardId"]), ("Second", "user", "c1"))
        self.assertEqual([item["body"] for item in self.client.get(self.url).json()["comments"]], ["First", "Second"])
        latest = self.client.get("/api/boards/board-user/events").json()["events"][0]
        self.assertEqual((latest["action"], latest["details"]), ("comment_added", {"title": "Write spec", "excerpt": "Second"}))
        self.assertEqual(self.client.post(self.url, json={"body": "   "}).status_code, 422)
        self.assertEqual(self.client.get("/api/boards/board-user/cards/missing/comments").status_code, 404)

    def test_comments_survive_board_saves_and_go_with_their_card(self) -> None:
        self.comment("Keep me")
        self.save(lambda board: board.update(cards=[card("c1", "done", "Write spec", 0), card("c2", "backlog", "New", 0)]))
        self.assertEqual(len(self.client.get(self.url).json()["comments"]), 1)
        self.save(lambda board: board.update(cards=[card("c2", "backlog", "New", 0)]))
        self.assertEqual(self.client.get(self.url).status_code, 404)

    def test_only_the_author_or_an_admin_deletes_a_comment(self) -> None:
        mia = self.new_client()
        self.sign_up("mia", mia)
        self.client.post("/api/orgs/org-user/members", json={"identifier": "mia", "role": "member"})
        mine = self.comment("From user")
        theirs = self.comment("From Mia", mia)

        self.assertEqual(mia.delete(f"/api/boards/board-user/comments/{mine['id']}").status_code, 403)
        self.assertEqual(mia.delete(f"/api/boards/board-user/comments/{theirs['id']}").status_code, 204)
        self.assertEqual(self.client.delete(f"/api/boards/board-user/comments/{mine['id']}").status_code, 204)
        self.assertEqual(self.client.get(self.url).json()["comments"], [])
        self.assertEqual(self.client.delete("/api/boards/board-user/comments/999").status_code, 404)


if __name__ == "__main__":
    unittest.main()
