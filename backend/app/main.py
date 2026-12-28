import sqlite3
from contextlib import asynccontextmanager, closing
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from app.ai_client import OpenRouterConfigurationError, OpenRouterError, complete
from app.ai_proposals import ChatRequest, ProposalError, propose_board_update
from app.auth import COOKIE_SECURE, authenticate, end_session, require_user, start_session
from app.board import BoardDocument, validate_board
from app.middleware import content_security_policy, inline_script_hashes, security_and_logging
from app.rate_limit import limit_ai_requests
from app.google_auth import (
    CALLBACK_PATH,
    FLOW_COOKIE,
    FLOW_MAX_AGE,
    GoogleLoginError,
    complete_login,
    google_enabled,
    start_login,
)
from app.database import (
    BoardIdentityError,
    BoardNotFoundError,
    BoardVersionError,
    NonEmptyColumnError,
    connect_database,
    find_or_create_google_user,
    get_board,
    get_profile,
    initialize_database,
    list_board_events,
    replace_board,
)

STATIC_DIR = Path(__file__).parent / "static"
CurrentUser = Annotated[str, Depends(require_user)]


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    yield


app = FastAPI(title="Project Management MVP", lifespan=lifespan)
app.middleware("http")(security_and_logging(content_security_policy(inline_script_hashes(STATIC_DIR))))


class LoginRequest(BaseModel):
    username: str
    password: str


def load_board(user_id: str) -> dict[str, Any]:
    board = get_board(user_id)
    if board is None:
        raise HTTPException(status_code=404, detail="Board not found")
    return board


def ai_http_error(error: Exception) -> HTTPException:
    status = 503 if isinstance(error, OpenRouterConfigurationError) else 502
    return HTTPException(status_code=status, detail=str(error))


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
        response = RedirectResponse(f"/?login_error={login_error.code}", status_code=302)
    except sqlite3.IntegrityError:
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


@app.get("/api/board")
def read_board(user_id: CurrentUser) -> dict:
    return load_board(user_id)


@app.get("/api/board/events")
def read_board_events(user_id: CurrentUser, limit: Annotated[int, Query(ge=1, le=200)] = 50) -> dict:
    return {"events": list_board_events(user_id, limit)}


# source is set by the client to label AI-confirmed saves; it is informational, not a security control.
@app.put("/api/board")
def write_board(document: BoardDocument, user_id: CurrentUser, source: Literal["user", "ai"] = "user") -> dict:
    current = load_board(user_id)
    if document.user.model_dump() != current["user"] or document.board.user_id != user_id:
        raise HTTPException(status_code=403, detail="Board does not belong to the signed-in user")
    validate_board(document)
    try:
        replace_board(user_id, document.board.model_dump(by_alias=True), source)
    except BoardNotFoundError as error:
        raise HTTPException(status_code=404, detail="Board not found") from error
    except BoardIdentityError as error:
        raise HTTPException(status_code=409, detail="Board id cannot be changed") from error
    except BoardVersionError as error:
        raise HTTPException(
            status_code=412, detail="Board changed elsewhere; reload to get the latest version."
        ) from error
    except NonEmptyColumnError as error:
        raise HTTPException(
            status_code=409,
            detail=f"Column {error.column_id} still contains cards; move or remove them first.",
        ) from error
    except sqlite3.IntegrityError as error:
        raise HTTPException(status_code=409, detail="Board contains an id or position already in use") from error
    return load_board(user_id)


@app.post("/api/ai/connectivity")
async def ai_connectivity(user_id: CurrentUser) -> dict[str, str]:
    limit_ai_requests(user_id)
    try:
        answer = await complete("What is 2 + 2?")
    except OpenRouterError as error:
        raise ai_http_error(error) from error
    return {"answer": answer}


@app.post("/api/ai/chat")
async def ai_chat(chat: ChatRequest, user_id: CurrentUser) -> dict:
    limit_ai_requests(user_id)
    board = load_board(user_id)
    try:
        response = await propose_board_update({"board": board["board"]}, chat)
    except (OpenRouterError, ProposalError) as error:
        raise ai_http_error(error) from error
    payload = response.model_dump(by_alias=True)
    if response.proposal is not None:
        # Leave out unset optional fields (e.g. update_card without details): the browser
        # applies every field present, and a null title or details would make the save invalid.
        payload["proposal"]["operations"] = [
            operation.model_dump(by_alias=True, exclude_none=True) for operation in response.proposal.operations
        ]
    return payload


app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="frontend")
