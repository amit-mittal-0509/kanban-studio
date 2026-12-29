import hashlib
import os
import secrets
import time
from contextlib import closing
from typing import Annotated

from fastapi import Depends, HTTPException, Request, Response

from app.database import connect_database
from app.passwords import hash_password, verify_password

SESSION_COOKIE = "pm_session"
SESSION_MAX_AGE = 60 * 60 * 24
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
LOGIN_MAX_FAILURES = 5
LOGIN_WINDOW = 5 * 60

# Checked when the username does not exist, so unknown and known usernames take similar time.
_DUMMY_HASH = hash_password("unused")
# Failed login timestamps per username. The app runs as a single process, so memory is enough.
failed_logins: dict[str, list[float]] = {}


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _recent_failures(username: str) -> list[float]:
    cutoff = time.time() - LOGIN_WINDOW
    recent = [moment for moment in failed_logins.get(username, []) if moment > cutoff]
    failed_logins[username] = recent
    return recent


def authenticate(username: str, password: str) -> str:
    """Return the user id for valid credentials; raise 429 when throttled or 401 when invalid."""
    if len(_recent_failures(username)) >= LOGIN_MAX_FAILURES:
        raise HTTPException(status_code=429, detail="Too many failed sign-in attempts. Try again in a few minutes.")

    with closing(connect_database()) as connection:
        user = connection.execute(
            "SELECT id, password_hash FROM users WHERE username = ?", (username,)
        ).fetchone()
    stored_hash = user["password_hash"] if user and user["password_hash"] else _DUMMY_HASH
    password_ok = verify_password(password, stored_hash)
    if not password_ok or stored_hash is _DUMMY_HASH:
        failed_logins[username].append(time.time())
        raise HTTPException(status_code=401, detail="Invalid username or password")

    failed_logins.pop(username, None)
    return user["id"]


def create_session(user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    with closing(connect_database()) as connection, connection:
        connection.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
        connection.execute(
            "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            (_token_hash(token), user_id, now + SESSION_MAX_AGE),
        )
    return token


def start_session(response: Response, user_id: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE,
        value=create_session(user_id),
        max_age=SESSION_MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=COOKIE_SECURE,
        path="/",
    )


def end_session(request: Request, response: Response) -> None:
    delete_session(request.cookies.get(SESSION_COOKIE))
    response.delete_cookie(key=SESSION_COOKIE, httponly=True, samesite="lax", secure=COOKIE_SECURE, path="/")


def read_session_user(token: str | None) -> str | None:
    if not token:
        return None
    with closing(connect_database()) as connection:
        session = connection.execute(
            "SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?",
            (_token_hash(token), int(time.time())),
        ).fetchone()
    return session["user_id"] if session else None


def delete_session(token: str | None) -> None:
    if not token:
        return
    with closing(connect_database()) as connection, connection:
        connection.execute("DELETE FROM sessions WHERE token_hash = ?", (_token_hash(token),))


def require_user(request: Request) -> str:
    user_id = read_session_user(request.cookies.get(SESSION_COOKIE))
    if user_id is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    request.state.user_id = user_id  # for the request log
    return user_id


CurrentUser = Annotated[str, Depends(require_user)]
