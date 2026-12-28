import unittest
import json
from unittest.mock import patch

import httpx

from app.ai_client import (
    MODEL,
    OPENROUTER_URL,
    OpenRouterConfigurationError,
    OpenRouterError,
    complete,
)
from tests.helpers import AppTestCase

class OpenRouterClientTests(unittest.IsolatedAsyncioTestCase):
    async def test_sends_model_prompt_and_key_and_returns_answer(self) -> None:
        captured: httpx.Request | None = None

        def respond(request: httpx.Request) -> httpx.Response:
            nonlocal captured
            captured = request
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": "4"}}]},
            )

        answer = await complete(
            "What is 2 + 2?", "test-key", httpx.MockTransport(respond)
        )

        self.assertEqual(answer, "4")
        self.assertIsNotNone(captured)
        assert captured is not None
        self.assertEqual(str(captured.url), OPENROUTER_URL)
        self.assertEqual(captured.headers["Authorization"], "Bearer test-key")
        self.assertEqual(
            json.loads(captured.read()),
            {
                "model": MODEL,
                "messages": [{"role": "user", "content": "What is 2 + 2?"}],
            },
        )

    async def test_rejects_missing_key(self) -> None:
        with self.assertRaisesRegex(OpenRouterConfigurationError, "not configured"):
            await complete("test", "")

    async def test_reports_upstream_status_without_returning_body(self) -> None:
        transport = httpx.MockTransport(
            lambda _: httpx.Response(429, text="sensitive provider detail")
        )
        with self.assertRaisesRegex(OpenRouterError, "HTTP 429") as raised:
            await complete("test", "test-key", transport)
        self.assertNotIn("sensitive provider detail", str(raised.exception))

    async def test_reports_malformed_and_empty_responses(self) -> None:
        for body in ({"choices": []}, {"choices": [{"message": {"content": " "}}]}):
            transport = httpx.MockTransport(lambda _, body=body: httpx.Response(200, json=body))
            with self.assertRaises(OpenRouterError):
                await complete("test", "test-key", transport)

    async def test_reports_network_failure(self) -> None:
        def fail(_: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("private network detail")

        with self.assertRaisesRegex(OpenRouterError, "Could not reach OpenRouter"):
            await complete("test", "test-key", httpx.MockTransport(fail))


class OpenRouterRouteTests(AppTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.sign_in()

    def test_connectivity_route_requires_sign_in(self) -> None:
        client = self.new_client()
        self.assertEqual(client.post("/api/ai/connectivity").status_code, 401)

    def test_connectivity_route_returns_answer(self) -> None:
        async def fake_complete(prompt: str) -> str:
            self.assertEqual(prompt, "What is 2 + 2?")
            return "4"

        with patch("app.main.complete", fake_complete):
            response = self.client.post("/api/ai/connectivity")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"answer": "4"})

    def test_connectivity_route_reports_missing_key(self) -> None:
        async def missing_key(_: str) -> str:
            raise OpenRouterConfigurationError("OPENROUTER_API_KEY is not configured")

        with patch("app.main.complete", missing_key):
            response = self.client.post("/api/ai/connectivity")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["detail"], "OPENROUTER_API_KEY is not configured")

    def test_connectivity_route_maps_upstream_failure(self) -> None:
        async def upstream_failure(_: str) -> str:
            raise OpenRouterError("OpenRouter returned HTTP 429")

        with patch("app.main.complete", upstream_failure):
            response = self.client.post("/api/ai/connectivity")
        self.assertEqual(response.status_code, 502)


if __name__ == "__main__":
    unittest.main()
