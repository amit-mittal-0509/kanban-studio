import base64
import hashlib
import hmac
import os
import secrets
from dataclasses import dataclass
from urllib.parse import urlencode

import httpx
import jwt

AUTHORIZATION_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
ISSUERS = ("https://accounts.google.com", "accounts.google.com")
CALLBACK_PATH = "/api/auth/google/callback"
FLOW_COOKIE = "pm_google_flow"
FLOW_MAX_AGE = 10 * 60
# Seconds of clock difference allowed when checking the ID token's iat and exp. Without it, a server
# clock even one second behind Google's rejects every fresh token as "not yet valid".
CLOCK_SKEW = 60

# Tests replace this with an httpx.MockTransport so no request reaches Google.
http_transport: httpx.AsyncBaseTransport | None = None


class GoogleLoginError(Exception):
    """A failed Google sign-in. `code` is a fixed value safe to show the user; `reason` is for the log."""

    def __init__(self, code: str, reason: str = "") -> None:
        super().__init__(code)
        self.code = code
        self.reason = reason


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str
    email: str
    name: str | None
    picture: str | None


def _client_id() -> str:
    return os.getenv("GOOGLE_CLIENT_ID", "")


def _allowed_emails() -> set[str]:
    return {email.strip().lower() for email in os.getenv("GOOGLE_ALLOWED_EMAILS", "").split(",") if email.strip()}


def google_enabled() -> bool:
    return bool(_client_id() and os.getenv("GOOGLE_CLIENT_SECRET"))


def redirect_uri() -> str:
    return os.getenv("APP_BASE_URL", "http://localhost:8000").rstrip("/") + CALLBACK_PATH


def _code_challenge(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def start_login() -> tuple[str, str]:
    """Return the Google authorization URL and the flow cookie value (state.nonce.verifier)."""
    state, nonce, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    query = urlencode({
        "client_id": _client_id(),
        "redirect_uri": redirect_uri(),
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "nonce": nonce,
        "code_challenge": _code_challenge(verifier),
        "code_challenge_method": "S256",
        "prompt": "select_account",
    })
    return f"{AUTHORIZATION_URL}?{query}", f"{state}.{nonce}.{verifier}"


async def complete_login(code: str, state: str, flow_cookie: str | None) -> GoogleIdentity:
    try:
        expected_state, nonce, verifier = (flow_cookie or "").split(".")
    except ValueError as error:
        raise GoogleLoginError("failed", "missing or malformed flow cookie") from error
    if not hmac.compare_digest(state, expected_state):
        raise GoogleLoginError("failed", "state does not match the flow cookie")

    try:
        async with httpx.AsyncClient(transport=http_transport, timeout=15) as client:
            token_response = await client.post(TOKEN_URL, data={
                "code": code,
                "client_id": _client_id(),
                "client_secret": os.getenv("GOOGLE_CLIENT_SECRET", ""),
                "redirect_uri": redirect_uri(),
                "grant_type": "authorization_code",
                "code_verifier": verifier,
            })
            token_response.raise_for_status()
            id_token = token_response.json()["id_token"]
            keys_response = await client.get(JWKS_URL)
            keys_response.raise_for_status()
            keys = jwt.PyJWKSet.from_dict(keys_response.json())
    except (httpx.HTTPError, ValueError, KeyError, jwt.PyJWTError) as error:
        raise GoogleLoginError("failed") from error

    try:
        key = keys[jwt.get_unverified_header(id_token)["kid"]]
        claims = jwt.decode(
            id_token,
            key=key,
            algorithms=["RS256"],
            audience=_client_id(),
            issuer=ISSUERS,
            leeway=CLOCK_SKEW,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except (jwt.PyJWTError, KeyError) as error:
        raise GoogleLoginError("failed") from error
    if not hmac.compare_digest(str(claims.get("nonce", "")), nonce):
        raise GoogleLoginError("failed", "nonce does not match")
    if claims.get("email_verified") is not True or not claims.get("email"):
        raise GoogleLoginError("unverified", "email missing or not verified")
    email = str(claims["email"]).lower()
    if email not in _allowed_emails():
        raise GoogleLoginError("not_allowed", "email not in GOOGLE_ALLOWED_EMAILS")
    return GoogleIdentity(
        sub=str(claims["sub"]), email=email, name=claims.get("name") or None, picture=claims.get("picture") or None
    )
