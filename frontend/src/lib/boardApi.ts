import { ApiError, request } from "@/lib/http";
import type { BoardData, Priority } from "@/lib/kanban";
import type { Role } from "@/lib/workspaceApi";

export class BoardConflictError extends Error {
  constructor() {
    super("Board changed elsewhere");
  }
}

type StoredCard = {
  id: string;
  columnId: string;
  title: string;
  details: string;
  position: number;
  assigneeId: string | null;
  priority: Priority;
  dueDate: string | null;
};

// GET /api/boards/{id}: the board plus the caller's role in its organization.
export type BoardDocument = {
  id: string;
  organizationId: string;
  name: string;
  version: number;
  role: Role;
  columns: { id: string; title: string; position: number }[];
  cards: StoredCard[];
};

// The body of PUT /api/boards/{id}.
export type BoardUpdate = Pick<BoardDocument, "version" | "columns" | "cards">;

// Who made a change, for the activity log: the user directly, or a confirmed AI proposal.
export type SaveSource = "user" | "ai";

export const boardDocumentToState = (document: Pick<BoardDocument, "columns" | "cards">): BoardData => {
  const columns = [...document.columns].sort((left, right) => left.position - right.position);
  const cardIds = new Map(columns.map((column) => [column.id, [] as string[]]));
  const cards: BoardData["cards"] = {};

  for (const card of [...document.cards].sort((left, right) => left.position - right.position)) {
    const { id, title, details, assigneeId, priority, dueDate } = card;
    cards[id] = { id, title, details, assigneeId, priority, dueDate };
    cardIds.get(card.columnId)?.push(id);
  }

  return {
    columns: columns.map((column) => ({ id: column.id, title: column.title, cardIds: cardIds.get(column.id) ?? [] })),
    cards,
  };
};

export const boardStateToUpdate = (version: number, state: BoardData): BoardUpdate => ({
  version,
  columns: state.columns.map((column, position) => ({ id: column.id, title: column.title, position })),
  cards: state.columns.flatMap((column) =>
    column.cardIds.map((cardId, position) => ({ ...state.cards[cardId], columnId: column.id, position })),
  ),
});

export const fetchBoard = (boardId: string) => request<BoardDocument>(`/api/boards/${boardId}`);

export const saveBoard = async (boardId: string, update: BoardUpdate, source: SaveSource = "user"): Promise<BoardDocument> => {
  try {
    return await request<BoardDocument>(`/api/boards/${boardId}${source === "ai" ? "?source=ai" : ""}`, { method: "PUT", body: update });
  } catch (error) {
    if (error instanceof ApiError && error.status === 412) throw new BoardConflictError();
    throw error;
  }
};
