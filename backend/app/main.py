import json
import re
import sqlite3
from contextlib import asynccontextmanager, closing
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from app.ai_client import OpenRouterError, complete
from app.auth import COOKIE_SECURE, CurrentUser, authenticate, end_session, start_session
from app.database import (
    UsernameTakenError,
    connect_database,
    create_password_user,
    find_or_create_google_user,
    get_profile,
    initialize_database,
)
from app.google_auth import (
    CALLBACK_PATH,
    FLOW_COOKIE,
    FLOW_MAX_AGE,
    GoogleLoginError,
    complete_login,
    google_enabled,
    start_login,
)
from app.middleware import auth_log, content_security_policy, inline_script_hashes, security_and_logging
from app.rate_limit import ai_requests, signups
from app.workspace_routes import ai_http_error, router as workspace_router

STATIC_DIR = Path(__file__).parent / "static"
USERNAME = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    yield


app = FastAPI(title="Kanban Studio", lifespan=lifespan)
app.middleware("http")(security_and_logging(content_security_policy(inline_script_hashes(STATIC_DIR))))


class LoginRequest(BaseModel):
    username: str
    password: str


class SignupRequest(BaseModel):
    username: str
    password: str = Field(min_length=8, max_length=128)
    name: str | None = Field(default=None, max_length=80)

    @field_validator("username")
    @classmethod
    def valid_username(cls, value: str) -> str:
        value = value.strip().lower()
        if not USERNAME.match(value):
            raise ValueError("Use 3 to 32 lowercase letters, digits, dots, dashes, or underscores, starting with a letter or digit")
        return value

    @field_validator("name")
    @classmethod
    def optional_name(cls, value: str | None) -> str | None:
        return value.strip() or None if value else None


@app.get("/api/health")
def health() -> dict[str, str]:
    try:
        with closing(connect_database()) as connection:
            connection.execute("SELECT 1")
    except sqlite3.Error as error:
        raise HTTPException(status_code=503, detail="Database unavailable") from error
    return {"status": "ok"}


@app.get("/api/hello")
def hello() -> dict[str, str]:
    return {"message": "Hello from FastAPI"}


@app.post("/api/login")
def login(credentials: LoginRequest, response: Response) -> dict[str, str]:
    user_id = authenticate(credentials.username, credentials.password)
    start_session(response, user_id)
    return {"user_id": user_id}


@app.post("/api/signup", status_code=201)
def signup(details: SignupRequest, request: Request, response: Response) -> dict:
    signups.hit(request.client.host if request.client else "unknown")
    try:
        user_id = create_password_user(details.username, details.password, details.name)
    except UsernameTakenError as error:
        raise HTTPException(status_code=409, detail="That username is taken.") from error
    start_session(response, user_id)
    return get_profile(user_id)


@app.get("/api/auth/providers")
def auth_providers() -> dict[str, bool]:
    return {"google": google_enabled()}


def require_google() -> None:
    if not google_enabled():
        raise HTTPException(status_code=404, detail="Not found")


@app.get("/api/auth/google/login", dependencies=[Depends(require_google)])
def google_login() -> RedirectResponse:
    url, flow = start_login()
    response = RedirectResponse(url, status_code=302)
    response.set_cookie(
        FLOW_COOKIE, flow, max_age=FLOW_MAX_AGE, httponly=True, samesite="lax", secure=COOKIE_SECURE, path=CALLBACK_PATH
    )
    return response


@app.get(CALLBACK_PATH, dependencies=[Depends(require_google)])
async def google_callback(request: Request, code: str = "", state: str = "", error: str = "") -> RedirectResponse:
    try:
        if error:
            raise GoogleLoginError("cancelled" if error == "access_denied" else "failed")
        identity = await complete_login(code, state, request.cookies.get(FLOW_COOKIE))
        user_id = find_or_create_google_user(identity.sub, identity.email, identity.name, identity.picture)
        response = RedirectResponse("/", status_code=302)
        start_session(response, user_id)
    except GoogleLoginError as login_error:
        # The user only sees the code; the log records why, without tokens or claims.
        cause = login_error.__cause__
        auth_log.warning(json.dumps({
            "event": "google_sign_in_failed",
            "code": login_error.code,
            "reason": f"{type(cause).__name__}: {cause}" if cause else login_error.reason,
        }))
        response = RedirectResponse(f"/?login_error={login_error.code}", status_code=302)
    except sqlite3.IntegrityError as integrity_error:
        auth_log.warning(json.dumps({"event": "google_sign_in_failed", "code": "failed", "reason": f"IntegrityError: {integrity_error}"}))
        response = RedirectResponse("/?login_error=failed", status_code=302)
    response.delete_cookie(FLOW_COOKIE, httponly=True, samesite="lax", secure=COOKIE_SECURE, path=CALLBACK_PATH)
    return response


@app.get("/api/me")
def current_user(user_id: CurrentUser) -> dict[str, str | None]:
    profile = get_profile(user_id)
    if profile is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return profile


@app.post("/api/logout")
def logout(request: Request, response: Response) -> dict[str, bool]:
    end_session(request, response)
    return {"logged_out": True}


@app.post("/api/ai/connectivity")
async def ai_connectivity(user_id: CurrentUser) -> dict[str, str]:
    ai_requests.hit(user_id)
    try:
        answer = await complete("What is 2 + 2?")
    except OpenRouterError as error:
        raise ai_http_error(error) from error
    return {"answer": answer}


app.include_router(workspace_router)
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="frontend")
