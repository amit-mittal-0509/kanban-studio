"""Organizations, members, boards, activity, comments, and the AI assistant.

Every route checks the caller's role through org_access or board_access. A non-member gets 404,
so ids from other organizations are not revealed; a member without the needed role gets 403."""

import sqlite3
from dataclasses import dataclass
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field

from app.ai_client import OpenRouterConfigurationError, OpenRouterError
from app.ai_proposals import ChatRequest, ProposalError, propose_board_update
from app.auth import CurrentUser
from app.board import BoardUpdate, NameRequest, validate_board
from app.boards import BoardNotFoundError, BoardVersionError, NonEmptyColumnError, get_board, list_board_events, replace_board
from app.organizations import (
    ConflictError,
    NotFoundError,
    Role,
    add_board,
    add_comment,
    add_member,
    add_organization,
    archive_board,
    board_role,
    change_role,
    comment_author,
    delete_comment,
    has_role,
    list_boards,
    list_comments,
    list_members,
    list_organizations,
    member_names,
    organization_role,
    remove_member,
    rename_board,
    rename_organization,
)
from app.rate_limit import ai_requests

router = APIRouter(prefix="/api")
FORBIDDEN = "Your role in this organization does not allow this."


@dataclass(frozen=True)
class Access:
    user_id: str
    organization_id: str
    role: str
    board_id: str | None = None


def org_access(minimum: Role):
    def dependency(organization_id: str, user_id: CurrentUser) -> Access:
        role = organization_role(user_id, organization_id)
        if role is None:
            raise HTTPException(status_code=404, detail="Organization not found")
        if not has_role(role, minimum):
            raise HTTPException(status_code=403, detail=FORBIDDEN)
        return Access(user_id, organization_id, role)
    return Depends(dependency)


def board_access(minimum: Role):
    def dependency(board_id: str, user_id: CurrentUser) -> Access:
        found = board_role(user_id, board_id)
        if found is None:
            raise HTTPException(status_code=404, detail="Board not found")
        organization_id, role = found
        if not has_role(role, minimum):
            raise HTTPException(status_code=403, detail=FORBIDDEN)
        return Access(user_id, organization_id, role, board_id)
    return Depends(dependency)


def ai_http_error(error: Exception) -> HTTPException:
    status = 503 if isinstance(error, OpenRouterConfigurationError) else 502
    return HTTPException(status_code=status, detail=str(error))


def http_error(error: NotFoundError | ConflictError) -> HTTPException:
    return HTTPException(status_code=404 if isinstance(error, NotFoundError) else 409, detail=str(error))


class MemberRequest(BaseModel):
    identifier: str = Field(min_length=1, description="Username or email of a user who has signed up")
    role: Role = "member"


class RoleRequest(BaseModel):
    role: Role


class CommentRequest(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


# Organizations

@router.get("/orgs")
def read_organizations(user_id: CurrentUser) -> dict:
    return {"organizations": list_organizations(user_id)}


@router.post("/orgs", status_code=201)
def create_organization(request: NameRequest, user_id: CurrentUser) -> dict:
    return add_organization(user_id, request.name.strip())


@router.patch("/orgs/{organization_id}", status_code=204)
def update_organization(request: NameRequest, access: Annotated[Access, org_access("admin")]) -> Response:
    rename_organization(access.organization_id, request.name.strip())
    return Response(status_code=204)


@router.get("/orgs/{organization_id}/members")
def read_members(access: Annotated[Access, org_access("viewer")]) -> dict:
    return {"members": list_members(access.organization_id), "role": access.role}


@router.post("/orgs/{organization_id}/members", status_code=201)
def create_member(request: MemberRequest, access: Annotated[Access, org_access("admin")]) -> dict:
    try:
        return add_member(access.organization_id, request.identifier.strip(), request.role)
    except (NotFoundError, ConflictError) as error:
        raise http_error(error) from error


@router.patch("/orgs/{organization_id}/members/{member_id}", status_code=204)
def update_member(member_id: str, request: RoleRequest, access: Annotated[Access, org_access("admin")]) -> Response:
    try:
        change_role(access.organization_id, member_id, request.role)
    except (NotFoundError, ConflictError) as error:
        raise http_error(error) from error
    return Response(status_code=204)


@router.delete("/orgs/{organization_id}/members/{member_id}", status_code=204)
def delete_member(member_id: str, access: Annotated[Access, org_access("viewer")]) -> Response:
    # Admins remove anyone; everyone else can only leave.
    if member_id != access.user_id and access.role != "admin":
        raise HTTPException(status_code=403, detail=FORBIDDEN)
    try:
        remove_member(access.organization_id, member_id)
    except (NotFoundError, ConflictError) as error:
        raise http_error(error) from error
    return Response(status_code=204)


@router.get("/orgs/{organization_id}/boards")
def read_boards(access: Annotated[Access, org_access("viewer")]) -> dict:
    return {"boards": list_boards(access.organization_id), "role": access.role}


@router.post("/orgs/{organization_id}/boards", status_code=201)
def create_board(request: NameRequest, access: Annotated[Access, org_access("admin")]) -> dict:
    return add_board(access.organization_id, request.name.strip())


# Boards

def load_board(board_id: str) -> dict:
    board = get_board(board_id)
    if board is None:
        raise HTTPException(status_code=404, detail="Board not found")
    return board


@router.get("/boards/{board_id}")
def read_board(access: Annotated[Access, board_access("viewer")]) -> dict:
    return {**load_board(access.board_id), "role": access.role}


# source is set by the client to label AI-confirmed saves; it is informational, not a security control.
@router.put("/boards/{board_id}")
def write_board(
    update: BoardUpdate, access: Annotated[Access, board_access("member")], source: Literal["user", "ai"] = "user"
) -> dict:
    names = member_names(access.organization_id)
    validate_board(update, set(names))
    try:
        replace_board(access.board_id, access.user_id, update.model_dump(by_alias=True, mode="json"), names, source)
    except BoardNotFoundError as error:
        raise HTTPException(status_code=404, detail="Board not found") from error
    except BoardVersionError as error:
        raise HTTPException(status_code=412, detail="Board changed elsewhere; reload to get the latest version.") from error
    except NonEmptyColumnError as error:
        raise HTTPException(
            status_code=409, detail=f"Column {error.column_id} still contains cards; move or remove them first."
        ) from error
    except sqlite3.IntegrityError as error:
        raise HTTPException(status_code=409, detail="Board contains an id or position already in use") from error
    return {**load_board(access.board_id), "role": access.role}


@router.patch("/boards/{board_id}", status_code=204)
def update_board(request: NameRequest, access: Annotated[Access, board_access("admin")]) -> Response:
    rename_board(access.board_id, request.name.strip())
    return Response(status_code=204)


@router.delete("/boards/{board_id}", status_code=204)
def delete_board(access: Annotated[Access, board_access("admin")]) -> Response:
    archive_board(access.board_id)
    return Response(status_code=204)


@router.get("/boards/{board_id}/events")
def read_board_events(
    access: Annotated[Access, board_access("viewer")], limit: Annotated[int, Query(ge=1, le=200)] = 50
) -> dict:
    return {"events": list_board_events(access.board_id, limit)}


# Comments

@router.get("/boards/{board_id}/cards/{card_id}/comments")
def read_comments(card_id: str, access: Annotated[Access, board_access("viewer")]) -> dict:
    try:
        return {"comments": list_comments(access.board_id, card_id)}
    except NotFoundError as error:
        raise http_error(error) from error


@router.post("/boards/{board_id}/cards/{card_id}/comments", status_code=201)
def create_comment(card_id: str, request: CommentRequest, access: Annotated[Access, board_access("member")]) -> dict:
    body = request.body.strip()
    if not body:
        raise HTTPException(status_code=422, detail="Comments cannot be empty")
    try:
        return add_comment(access.board_id, card_id, access.user_id, body)
    except NotFoundError as error:
        raise http_error(error) from error


@router.delete("/boards/{board_id}/comments/{comment_id}", status_code=204)
def remove_comment(comment_id: int, access: Annotated[Access, board_access("viewer")]) -> Response:
    try:
        author = comment_author(access.board_id, comment_id)
    except NotFoundError as error:
        raise http_error(error) from error
    # Authors delete their own comments; admins can delete any.
    if author != access.user_id and access.role != "admin":
        raise HTTPException(status_code=403, detail="Only the author or an admin can delete this comment.")
    delete_comment(comment_id)
    return Response(status_code=204)


# AI assistant

@router.post("/boards/{board_id}/ai/chat")
async def ai_chat(chat: ChatRequest, access: Annotated[Access, board_access("member")]) -> dict:
    ai_requests.hit(access.user_id)
    board = load_board(access.board_id)
    try:
        response = await propose_board_update({"board": board}, chat)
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
