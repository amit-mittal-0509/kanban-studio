from datetime import date
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

Priority = Literal["low", "medium", "high", "urgent"]


class ApiModel(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class ColumnData(ApiModel):
    id: str = Field(min_length=1)
    title: str = Field(min_length=1, max_length=80)
    position: int = Field(ge=0)


class CardData(ApiModel):
    id: str = Field(min_length=1)
    column_id: str = Field(alias="columnId", min_length=1)
    title: str = Field(min_length=1, max_length=200)
    details: str = Field(default="", max_length=10_000)
    position: int = Field(ge=0)
    assignee_id: str | None = Field(default=None, alias="assigneeId")
    priority: Priority = "medium"
    due_date: date | None = Field(default=None, alias="dueDate")


class BoardUpdate(ApiModel):
    """The body of PUT /api/boards/{id}: the whole board, based on the given version."""

    version: int = Field(ge=0)
    columns: list[ColumnData] = Field(min_length=1)
    cards: list[CardData]


class NameRequest(ApiModel):
    name: str = Field(min_length=1, max_length=80)


def _is_contiguous(positions: list[int]) -> bool:
    return sorted(positions) == list(range(len(positions)))


def validate_board(board: BoardUpdate, member_ids: set[str]) -> None:
    columns = board.columns
    column_ids = [column.id for column in columns]
    if len(set(column_ids)) != len(columns) or not _is_contiguous([column.position for column in columns]):
        raise HTTPException(status_code=422, detail="Column ids and positions must be unique and contiguous")
    if any(not column.title.strip() for column in columns):
        raise HTTPException(status_code=422, detail="Column titles cannot be empty")

    cards = board.cards
    if len({card.id for card in cards}) != len(cards):
        raise HTTPException(status_code=422, detail="Card ids must be unique")
    positions_by_column: dict[str, list[int]] = {column_id: [] for column_id in column_ids}
    for card in cards:
        if card.column_id not in positions_by_column:
            raise HTTPException(status_code=422, detail="Card column does not belong to this board")
        if not card.title.strip():
            raise HTTPException(status_code=422, detail="Card titles cannot be empty")
        if card.assignee_id is not None and card.assignee_id not in member_ids:
            raise HTTPException(status_code=422, detail="Cards can only be assigned to organization members")
        positions_by_column[card.column_id].append(card.position)
    if not all(_is_contiguous(positions) for positions in positions_by_column.values()):
        raise HTTPException(status_code=422, detail="Card positions must be unique and contiguous within each column")
