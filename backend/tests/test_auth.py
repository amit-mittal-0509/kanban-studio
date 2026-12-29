import sqlite3
import time
import unittest
from contextlib import closing

from app.auth import LOGIN_MAX_FAILURES, LOGIN_WINDOW, failed_logins
from app.passwords import hash_password, verify_password
from tests.helpers import AppTestCase


class PasswordTests(unittest.TestCase):
    def test_hash_is_salted_and_verifies(self) -> None:
        first, second = hash_password("password"), hash_password("password")
        self.assertNotEqual(first, second)
        self.assertNotIn("password", first)
        self.assertTrue(verify_password("password", first))
        self.assertFalse(verify_password("wrong", first))


class AuthTests(AppTestCase):
    def login(self, password: str = "password", username: str = "user"):
        return self.client.post("/api/login", json={"username": username, "password": password})

    def test_login_sets_http_only_session_cookie(self) -> None:
        response = self.login()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"user_id": "user"})
        cookie = response.headers["set-cookie"].lower()
        self.assertIn("httponly", cookie)
        self.assertIn("samesite=lax", cookie)
        self.assertEqual(self.client.get("/api/me").json(), {
            "userId": "user", "username": "user", "name": "user", "email": None, "avatarUrl": None,
        })

    def test_password_is_stored_hashed(self) -> None:
        with closing(sqlite3.connect(self.database_file)) as connection:
            stored = connection.execute("SELECT password_hash FROM users WHERE id = 'user'").fetchone()[0]
        self.assertTrue(stored.startswith("scrypt$"))
        self.assertTrue(verify_password("password", stored))

    def test_login_rejects_invalid_credentials(self) -> None:
        self.assertEqual(self.login("wrong").status_code, 401)
        self.assertEqual(self.login(username="nobody").status_code, 401)
        self.assertEqual(self.client.get("/api/me").status_code, 401)

    def test_current_user_requires_a_valid_session(self) -> None:
        self.assertEqual(self.client.get("/api/me").status_code, 401)

        self.client.cookies.set("pm_session", "not-a-real-session")
        self.assertEqual(self.client.get("/api/me").status_code, 401)

    def test_logout_revokes_the_session_on_the_server(self) -> None:
        self.login()
        copied_token = self.client.cookies.get("pm_session")

        response = self.client.post("/api/logout")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/me").status_code, 401)
        other_client = self.new_client()
        other_client.cookies.set("pm_session", copied_token)
        self.assertEqual(other_client.get("/api/me").status_code, 401)

    def test_expired_session_is_rejected(self) -> None:
        self.login()
        with closing(sqlite3.connect(self.database_file)) as connection, connection:
            connection.execute("UPDATE sessions SET expires_at = ?", (int(time.time()) - 1,))
        self.assertEqual(self.client.get("/api/me").status_code, 401)

    def test_only_the_session_token_hash_is_stored(self) -> None:
        self.login()
        token = self.client.cookies.get("pm_session")
        with closing(sqlite3.connect(self.database_file)) as connection:
            stored = [row[0] for row in connection.execute("SELECT token_hash FROM sessions")]
        self.assertEqual(len(stored), 1)
        self.assertNotIn(token, stored)

    def test_repeated_failures_are_throttled_until_the_window_passes(self) -> None:
        for _ in range(LOGIN_MAX_FAILURES):
            self.assertEqual(self.login("wrong").status_code, 401)

        response = self.login()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(self.client.get("/api/me").status_code, 401)

        failed_logins["user"] = [moment - LOGIN_WINDOW for moment in failed_logins["user"]]
        self.assertEqual(self.login().status_code, 200)

    def test_successful_login_resets_the_failure_count(self) -> None:
        for _ in range(LOGIN_MAX_FAILURES - 1):
            self.login("wrong")
        self.assertEqual(self.login().status_code, 200)
        self.assertEqual(self.login("wrong").status_code, 401)
        self.assertEqual(self.login().status_code, 200)

    def test_cross_site_form_posts_are_rejected(self) -> None:
        # A cross-site HTML form can only send form-encoded bodies; JSON-only routes reject them.
        response = self.client.post("/api/login", data={"username": "user", "password": "password"})
        self.assertEqual(response.status_code, 422)
        self.assertNotIn("set-cookie", response.headers)

        self.login()
        response = self.client.put("/api/boards/board-user", data={"board": "x"})
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
