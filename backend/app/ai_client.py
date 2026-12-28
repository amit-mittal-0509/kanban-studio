import os
import httpx

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
MODEL = "meta/muse-ember-1.1"


class OpenRouterError(Exception):
    """A safe, user-facing OpenRouter request failure."""


class OpenRouterConfigurationError(OpenRouterError):
    """OpenRouter cannot be called with the current configuration."""


async def complete(
    prompt: str,
    api_key: str | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> str:
    key = api_key if api_key is not None else os.getenv("OPENROUTER_API_KEY")
    if not key:
        raise OpenRouterConfigurationError("OPENROUTER_API_KEY is not configured")

    try:
        async with httpx.AsyncClient(transport=transport, timeout=30) as client:
            response = await client.post(
                OPENROUTER_URL,
                headers={"Authorization": f"Bearer {key}"},
                json={
                    "model": MODEL,
                    "messages": [{"role": "user", "content": prompt}],
                },
            )
            response.raise_for_status()
    except httpx.HTTPStatusError as error:
        raise OpenRouterError(
            f"OpenRouter returned HTTP {error.response.status_code}"
        ) from error
    except httpx.RequestError as error:
        raise OpenRouterError("Could not reach OpenRouter") from error

    try:
        content = response.json()["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as error:
        raise OpenRouterError("OpenRouter returned an invalid response") from error
    if not isinstance(content, str) or not content.strip():
        raise OpenRouterError("OpenRouter returned an empty response")
    return content.strip()
