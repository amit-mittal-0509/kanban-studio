from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field


class ApiModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class UserData(ApiModel):
    id: str = Field(min_length=1)
    username: str = Field(min_length=1)


class ColumnData(ApiModel):
    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    position: int = Field(ge=0)


class CardData(ApiModel):
    id: str = Field(min_length=1)
    column_id: str = Field(alias="columnId", min_length=1)
    title: str = Field(min_length=1)
    details: str = ""
    position: int = Field(ge=0)


class BoardData(ApiModel):
    id: str = Field(min_length=1)
    user_id: str = Field(alias="userId", min_length=1)
    version: int = Field(ge=0)
    columns: list[ColumnData] = Field(min_length=1)
    cards: list[CardData]


class BoardDocument(ApiModel):
    user: UserData
    board: BoardData


def _is_contiguous(positions: list[int]) -> bool:
    return sorted(positions) == list(range(len(positions)))


def validate_board(document: BoardDocument) -> None:
    if document.user.id != document.board.user_id:
        raise HTTPException(status_code=422, detail="Board owner does not match user")

    columns = document.board.columns
    column_ids = [column.id for column in columns]
    if len(set(column_ids)) != len(columns) or not _is_contiguous([column.position for column in columns]):
        raise HTTPException(status_code=422, detail="Column ids and positions must be unique and contiguous")
    if any(not column.title.strip() for column in columns):
        raise HTTPException(status_code=422, detail="Column titles cannot be empty")

    cards = document.board.cards
    if len({card.id for card in cards}) != len(cards):
        raise HTTPException(status_code=422, detail="Card ids must be unique")
    positions_by_column: dict[str, list[int]] = {column_id: [] for column_id in column_ids}
    for card in cards:
        if card.column_id not in positions_by_column:
            raise HTTPException(status_code=422, detail="Card column does not belong to this board")
        if not card.title.strip():
            raise HTTPException(status_code=422, detail="Card titles cannot be empty")
        positions_by_column[card.column_id].append(card.position)
    if not all(_is_contiguous(positions) for positions in positions_by_column.values()):
        raise HTTPException(status_code=422, detail="Card positions must be unique and contiguous within each column")
