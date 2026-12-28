import base64
import hashlib
import json
import os
import time
import unittest
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

from app import google_auth
from tests.helpers import AppTestCase

CLIENT_ID = "test-client.apps.googleusercontent.com"
ALLOWED = "allowed@example.com"
GOOGLE_ENV = {
    "GOOGLE_CLIENT_ID": CLIENT_ID,
    "GOOGLE_CLIENT_SECRET": "test-secret",
    "GOOGLE_ALLOWED_EMAILS": f"{ALLOWED.upper()}, other@example.com",
    "APP_BASE_URL": "http://localhost:8000",
}


def make_key(kid: str) -> tuple[rsa.RSAPrivateKey, dict]:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key()))
    return private_key, {**jwk, "kid": kid, "alg": "RS256", "use": "sig"}


SIGNING_KEY, SIGNING_JWK = make_key("google-key")
OTHER_KEY, _ = make_key("google-key")


class FakeGoogle:
    """Answers Google's token and key endpoints and records the token request."""

    def __init__(self) -> None:
        self.claims: dict = {}
        self.signing_key = SIGNING_KEY
        self.token_status = 200
        self.token_request: dict[str, list[str]] = {}

    def handle(self, request: httpx.Request) -> httpx.Response:
        if str(request.url) == google_auth.JWKS_URL:
            return httpx.Response(200, json={"keys": [SIGNING_JWK]})
        assert str(request.url) == google_auth.TOKEN_URL
        self.token_request = parse_qs(request.content.decode())
        if self.token_status != 200:
            return httpx.Response(self.token_status, json={"error": "invalid_grant"})
        token = jwt.encode(self.claims, self.signing_key, algorithm="RS256", headers={"kid": "google-key"})
        return httpx.Response(200, json={"id_token": token, "access_token": "unused"})


class GoogleSignInTests(AppTestCase):
    def setUp(self) -> None:
        environment = patch.dict(os.environ, GOOGLE_ENV)
        environment.start()
        self.addCleanup(environment.stop)
        self.google = FakeGoogle()
        transport = patch.object(google_auth, "http_transport", httpx.MockTransport(self.google.handle))
        transport.start()
        self.addCleanup(transport.stop)
        super().setUp()

    def start(self) -> dict[str, str]:
        response = self.client.get("/api/auth/google/login", follow_redirects=False)
        self.assertEqual(response.status_code, 302)
        location = urlsplit(response.headers["location"])
        self.assertEqual(f"{location.scheme}://{location.netloc}{location.path}", google_auth.AUTHORIZATION_URL)
        return {key: values[0] for key, values in parse_qs(location.query).items()}

    def claims(self, params: dict[str, str], **overrides) -> dict:
        now = int(time.time())
        claims = {
            "iss": "https://accounts.google.com",
            "aud": CLIENT_ID,
            "sub": "google-subject-1",
            "email": ALLOWED,
            "email_verified": True,
            "nonce": params["nonce"],
            "iat": now,
            "exp": now + 300,
        }
        return {**claims, **overrides}

    def finish(self, params: dict[str, str], state: str | None = None) -> httpx.Response:
        return self.client.get(
            "/api/auth/google/callback",
            params={"code": "auth-code", "state": state or params["state"]},
            follow_redirects=False,
        )

    def sign_in_with_google(self, **overrides) -> httpx.Response:
        params = self.start()
        self.google.claims = self.claims(params, **overrides)
        return self.finish(params)

    def assert_rejected(self, response: httpx.Response, code: str = "failed") -> None:
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["location"], f"/?login_error={code}")
        self.assertEqual(self.client.get("/api/me").status_code, 401)

    def test_providers_reports_google_enabled(self) -> None:
        self.assertEqual(self.client.get("/api/auth/providers").json(), {"google": True})

    def test_login_redirect_uses_pkce_state_and_nonce(self) -> None:
        params = self.start()
        self.assertEqual(params["client_id"], CLIENT_ID)
        self.assertEqual(params["redirect_uri"], "http://localhost:8000/api/auth/google/callback")
        self.assertEqual(params["response_type"], "code")
        self.assertEqual(params["scope"], "openid email profile")
        self.assertEqual(params["code_challenge_method"], "S256")
        self.assertTrue(params["state"] and params["nonce"] and params["code_challenge"])
        self.assertNotIn("test-secret", str(params))

    def test_first_sign_in_creates_a_user_with_its_own_board(self) -> None:
        params = self.start()
        self.google.claims = self.claims(params)
        response = self.finish(params)

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["location"], "/")
        sent = self.google.token_request
        self.assertEqual(sent["client_secret"], ["test-secret"])
        self.assertEqual(sent["redirect_uri"], ["http://localhost:8000/api/auth/google/callback"])
        verifier = sent["code_verifier"][0]
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        self.assertEqual(challenge, params["code_challenge"])

        user_id = self.client.get("/api/me").json()["userId"]
        self.assertNotEqual(user_id, "user")
        document = self.client.get("/api/board").json()
        self.assertEqual(document["user"]["username"], ALLOWED)
        self.assertEqual(
            [column["title"] for column in document["board"]["columns"]],
            ["Backlog", "Selected for Development", "In Progress", "Done"],
        )
        self.assertNotIn("backlog", [column["id"] for column in document["board"]["columns"]])

    def test_second_sign_in_reuses_the_same_user(self) -> None:
        self.sign_in_with_google()
        first = self.client.get("/api/me").json()["userId"]
        self.client.post("/api/logout")
        self.sign_in_with_google(email=ALLOWED.upper())
        self.assertEqual(self.client.get("/api/me").json()["userId"], first)

    def test_profile_shows_google_name_and_photo_and_refreshes_them(self) -> None:
        self.sign_in_with_google(name="Ada Lovelace", picture="https://lh3.googleusercontent.com/a/ada")
        profile = self.client.get("/api/me").json()
        self.assertEqual(profile["name"], "Ada Lovelace")
        self.assertEqual(profile["email"], ALLOWED)
        self.assertEqual(profile["avatarUrl"], "https://lh3.googleusercontent.com/a/ada")

        self.client.post("/api/logout")
        self.sign_in_with_google(name="Ada King", picture="https://lh3.googleusercontent.com/a/new")
        profile = self.client.get("/api/me").json()
        self.assertEqual((profile["name"], profile["avatarUrl"]), ("Ada King", "https://lh3.googleusercontent.com/a/new"))

    def test_profile_falls_back_to_email_without_a_google_name(self) -> None:
        self.sign_in_with_google()
        profile = self.client.get("/api/me").json()
        self.assertEqual(profile["name"], ALLOWED)
        self.assertIsNone(profile["avatarUrl"])

    def test_rejects_wrong_or_missing_state(self) -> None:
        params = self.start()
        self.google.claims = self.claims(params)
        self.assert_rejected(self.finish(params, state="forged"))

        params = self.start()
        self.client.cookies.clear()
        self.assert_rejected(self.finish(params))

    def test_rejects_invalid_id_tokens(self) -> None:
        cases = {
            "wrong nonce": {"nonce": "other"},
            "wrong audience": {"aud": "someone-else"},
            "wrong issuer": {"iss": "https://evil.example.com"},
            "expired": {"exp": int(time.time()) - 60},
        }
        for name, overrides in cases.items():
            with self.subTest(name):
                self.assert_rejected(self.sign_in_with_google(**overrides))

    def test_rejects_token_signed_by_another_key(self) -> None:
        self.google.signing_key = OTHER_KEY
        self.assert_rejected(self.sign_in_with_google())

    def test_rejects_unverified_and_unlisted_emails(self) -> None:
        self.assert_rejected(self.sign_in_with_google(email_verified=False), "unverified")
        self.assert_rejected(self.sign_in_with_google(email="stranger@example.com"), "not_allowed")

    def test_reports_cancel_and_token_endpoint_failure(self) -> None:
        response = self.client.get("/api/auth/google/callback?error=access_denied", follow_redirects=False)
        self.assert_rejected(response, "cancelled")

        self.google.token_status = 400
        self.assert_rejected(self.sign_in_with_google())

    def test_flow_cookie_is_scoped_and_cleared(self) -> None:
        response = self.client.get("/api/auth/google/login", follow_redirects=False)
        cookie = response.headers["set-cookie"].lower()
        self.assertIn("httponly", cookie)
        self.assertIn("path=/api/auth/google/callback", cookie)
        self.assertNotIn("test-secret", cookie)

        params = {key: values[0] for key, values in parse_qs(urlsplit(response.headers["location"]).query).items()}
        self.google.claims = self.claims(params)
        self.finish(params)
        self.assertIsNone(self.client.cookies.get(google_auth.FLOW_COOKIE))

    def test_google_user_cannot_touch_another_users_board(self) -> None:
        owner = self.new_client()
        self.sign_in(owner)
        owner_board = owner.get("/api/board").json()
        owner_board["board"]["cards"] = [{"id": "owner-card", "columnId": "backlog", "title": "Private", "details": "", "position": 0}]
        self.assertEqual(owner.put("/api/board", json=owner_board).status_code, 200)

        self.sign_in_with_google()
        own = self.client.get("/api/board").json()
        self.assertNotIn("Private", json.dumps(own))

        stolen = {**own, "board": {**owner.get("/api/board").json()["board"], "userId": own["user"]["id"]}}
        self.assertIn(self.client.put("/api/board", json=stolen).status_code, (403, 409))
        hijack = json.loads(json.dumps(own))
        hijack["board"]["columns"][0]["id"] = "backlog"
        hijack["board"]["cards"] = [{"id": "owner-card", "columnId": "backlog", "title": "Taken", "details": "", "position": 0}]
        self.assertEqual(self.client.put("/api/board", json=hijack).status_code, 409)

        after = owner.get("/api/board").json()["board"]
        self.assertEqual(after["cards"][0]["title"], "Private")
        self.assertIn("backlog", [column["id"] for column in after["columns"]])


class GoogleDisabledTests(AppTestCase):
    def setUp(self) -> None:
        environment = patch.dict(os.environ, {"GOOGLE_CLIENT_ID": "", "GOOGLE_CLIENT_SECRET": ""})
        environment.start()
        self.addCleanup(environment.stop)
        super().setUp()

    def test_google_is_hidden_and_routes_are_not_found(self) -> None:
        self.assertEqual(self.client.get("/api/auth/providers").json(), {"google": False})
        self.assertEqual(self.client.get("/api/auth/google/login", follow_redirects=False).status_code, 404)
        self.assertEqual(self.client.get("/api/auth/google/callback", follow_redirects=False).status_code, 404)


if __name__ == "__main__":
    unittest.main()
