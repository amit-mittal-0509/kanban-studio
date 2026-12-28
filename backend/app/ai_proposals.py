import json
from copy import deepcopy
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError, model_validator

from app.ai_client import complete

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class ProposalModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CreateCard(ProposalModel):
    type: Literal["create_card"]
    column_id: str = Field(alias="columnId", min_length=1)
    title: ShortText
    details: str = ""
    id: str | None = None


class UpdateCard(ProposalModel):
    type: Literal["update_card"]
    id: str = Field(min_length=1)
    title: ShortText | None = None
    details: str | None = None

    @model_validator(mode="after")
    def has_a_change(self):
        if self.title is None and self.details is None:
            raise ValueError("update_card must include title or details")
        return self


class MoveCard(ProposalModel):
    type: Literal["move_card"]
    id: str = Field(min_length=1)
    column_id: str = Field(alias="columnId", min_length=1)


class DeleteCard(ProposalModel):
    type: Literal["delete_card"]
    id: str = Field(min_length=1)


class AddColumn(ProposalModel):
    type: Literal["add_column"]
    title: ShortText
    id: str | None = None


class RenameColumn(ProposalModel):
    type: Literal["rename_column"]
    column_id: str = Field(alias="columnId", min_length=1)
    title: ShortText


class DeleteColumn(ProposalModel):
    type: Literal["delete_column"]
    column_id: str = Field(alias="columnId", min_length=1)


Operation = Annotated[
    CreateCard | UpdateCard | MoveCard | DeleteCard | AddColumn | RenameColumn | DeleteColumn,
    Field(discriminator="type"),
]


class Proposal(ProposalModel):
    summary: ShortText
    operations: list[Operation] = Field(min_length=1, max_length=20)


class ProposalResponse(ProposalModel):
    assistant_text: ShortText = Field(alias="assistantText")
    proposal: Proposal | None


class ChatTurn(ProposalModel):
    role: Literal["user", "assistant"]
    content: ShortText


class ChatRequest(ProposalModel):
    message: ShortText
    history: list[ChatTurn] = Field(default_factory=list, max_length=12)


class ProposalError(Exception):
    """The model response is not a usable board proposal."""


INSTRUCTIONS = (
    "You are the project board assistant. Return only a JSON object with keys "
    '"assistantText" and "proposal". Set proposal to null for ordinary questions. '
    "For requested board changes, proposal must contain a concise summary and an "
    "ordered operations list. Allowed operations are create_card (columnId,title,details), "
    "update_card (id,title and/or details), move_card (id,columnId), delete_card (id), "
    "add_column (title), rename_column (columnId,title), and delete_column (columnId). "
    "Use only IDs present in the board for existing items. When a later operation in the "
    'same proposal needs a card or column created earlier, give the new item an "id" that '
    'is a temporary reference such as "new-1" and use that reference in the later operation '
    "(for example add_column with id new-1, then move_card with columnId new-1). Never use "
    "a title as an id, and never give a new item an id that already exists on the board. "
    "Do not claim any change was applied; it is only a proposal. Each operation is a flat "
    'object whose "type" key names the operation; use no other keys than those listed. '
    "Example reply: "
    '{"assistantText": "I can add an Archive column and move the card there.", '
    '"proposal": {"summary": "Add Archive and move a card", "operations": ['
    '{"type": "add_column", "id": "new-1", "title": "Archive"}, '
    '{"type": "move_card", "id": "<existing card id>", "columnId": "new-1"}]}}'
)


def _find(items: list[dict], item_id: str, error: str) -> dict:
    item = next((item for item in items if item["id"] == item_id), None)
    if item is None:
        raise ProposalError(error)
    return item


def _count_in_column(cards: list[dict], column_id: str) -> int:
    return sum(card["columnId"] == column_id for card in cards)


def _compact_positions(cards: list[dict], column_id: str) -> None:
    matching = sorted(
        (card for card in cards if card["columnId"] == column_id),
        key=lambda card: card["position"],
    )
    for position, card in enumerate(matching):
        card["position"] = position


def validate_operations(board: dict, proposal: Proposal) -> Proposal:
    document = deepcopy(board)
    columns = document["board"]["columns"]
    cards = document["board"]["cards"]
    normalized: list[Operation] = []
    # Temporary ids the model gave to new items, mapped to the real generated ids.
    references: dict[str, str] = {}

    def register(reference: str | None, real_id: str) -> None:
        if reference is None:
            return
        existing = {item["id"] for item in columns + cards} | set(references)
        if reference in existing:
            raise ProposalError("A proposed new item reuses an id that is already in use")
        references[reference] = real_id

    for operation in proposal.operations:
        resolved: dict[str, str] = {}
        if isinstance(operation, (UpdateCard, MoveCard, DeleteCard)):
            resolved["id"] = references.get(operation.id, operation.id)
        if isinstance(operation, (CreateCard, MoveCard, RenameColumn, DeleteColumn)):
            resolved["column_id"] = references.get(operation.column_id, operation.column_id)
        operation = operation.model_copy(update=resolved)

        if isinstance(operation, CreateCard):
            _find(columns, operation.column_id, "A proposed card refers to a column that does not exist")
            card_id = str(uuid4())
            register(operation.id, card_id)
            cards.append({
                "id": card_id,
                "columnId": operation.column_id,
                "title": operation.title,
                "details": operation.details,
                "position": _count_in_column(cards, operation.column_id),
            })
            operation = operation.model_copy(update={"id": card_id})
        elif isinstance(operation, UpdateCard):
            card = _find(cards, operation.id, "A proposed card update refers to an unknown card")
            if operation.title is not None:
                card["title"] = operation.title
            if operation.details is not None:
                card["details"] = operation.details
        elif isinstance(operation, MoveCard):
            card = _find(cards, operation.id, "A proposed move refers to an unknown card")
            _find(columns, operation.column_id, "A proposed move refers to a column that does not exist")
            source_id = card["columnId"]
            cards.remove(card)
            card["columnId"] = operation.column_id
            card["position"] = _count_in_column(cards, operation.column_id)
            cards.append(card)
            _compact_positions(cards, source_id)
        elif isinstance(operation, DeleteCard):
            card = _find(cards, operation.id, "A proposed deletion refers to an unknown card")
            cards.remove(card)
            _compact_positions(cards, card["columnId"])
        elif isinstance(operation, AddColumn):
            column_id = str(uuid4())
            register(operation.id, column_id)
            columns.append({"id": column_id, "title": operation.title, "position": len(columns)})
            operation = operation.model_copy(update={"id": column_id})
        elif isinstance(operation, RenameColumn):
            column = _find(columns, operation.column_id, "A proposed rename refers to an unknown column")
            column["title"] = operation.title
        else:
            column = _find(columns, operation.column_id, "A proposed deletion refers to an unknown column")
            if _count_in_column(cards, operation.column_id):
                raise ProposalError("A proposed column deletion requires an empty column")
            columns.remove(column)
            if not columns:
                raise ProposalError("A board must keep at least one column")
            for position, remaining in enumerate(columns):
                remaining["position"] = position
        normalized.append(operation)

    return Proposal(summary=proposal.summary, operations=normalized)


async def propose_board_update(board: dict, request: ChatRequest) -> ProposalResponse:
    conversation = [turn.model_dump() for turn in request.history]
    conversation.append({"role": "user", "content": request.message})
    prompt = (
        f"{INSTRUCTIONS}\n\n"
        f"Current board:\n{json.dumps(board, ensure_ascii=False)}\n\n"
        f"Conversation:\n{json.dumps(conversation, ensure_ascii=False)}"
    )
    try:
        raw = await complete(prompt)
        response = ProposalResponse.model_validate_json(raw)
        if response.proposal is not None:
            response = response.model_copy(
                update={"proposal": validate_operations(board, response.proposal)}
            )
        return response
    except (ValidationError, ValueError, TypeError, KeyError, IndexError) as error:
        raise ProposalError("The assistant returned an invalid proposal") from error
