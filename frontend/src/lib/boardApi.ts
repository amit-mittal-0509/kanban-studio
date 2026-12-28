import type { BoardData } from "@/lib/kanban";

export class BoardConflictError extends Error {
  constructor() {
    super("Board changed elsewhere");
  }
}

export type BoardUser = {
  id: string;
  username: string;
};

export type BoardDocument = {
  user: BoardUser;
  board: {
    id: string;
    userId: string;
    version: number;
    columns: { id: string; title: string; position: number }[];
    cards: {
      id: string;
      columnId: string;
      title: string;
      details: string;
      position: number;
    }[];
  };
};

export const boardDocumentToState = (document: BoardDocument): BoardData => {
  const columns = [...document.board.columns].sort((left, right) => left.position - right.position);
  const cardIds = new Map(columns.map((column) => [column.id, [] as string[]]));
  const cards: BoardData["cards"] = {};

  for (const card of [...document.board.cards].sort((left, right) => left.position - right.position)) {
    cards[card.id] = { id: card.id, title: card.title, details: card.details };
    cardIds.get(card.columnId)?.push(card.id);
  }

  return {
    columns: columns.map((column) => ({
      id: column.id,
      title: column.title,
      cardIds: cardIds.get(column.id) ?? [],
    })),
    cards,
  };
};

export const boardStateToDocument = (
  user: BoardUser,
  board: { id: string; version: number },
  state: BoardData,
): BoardDocument => ({
  user,
  board: {
    id: board.id,
    userId: user.id,
    version: board.version,
    columns: state.columns.map((column, position) => ({
      id: column.id,
      title: column.title,
      position,
    })),
    cards: state.columns.flatMap((column) =>
      column.cardIds.map((cardId, position) => ({
        ...state.cards[cardId],
        columnId: column.id,
        position,
      })),
    ),
  },
});

export const fetchBoard = async (): Promise<BoardDocument> => {
  const response = await fetch("/api/board", { credentials: "include" });
  if (!response.ok) throw new Error("Board request failed");
  return await response.json() as BoardDocument;
};

// Who made a change, for the activity log: the user directly, or a confirmed AI proposal.
export type SaveSource = "user" | "ai";

export const saveBoard = async (document: BoardDocument, source: SaveSource = "user"): Promise<BoardDocument> => {
  const response = await fetch(source === "ai" ? "/api/board?source=ai" : "/api/board", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(document),
  });
  if (response.status === 412) throw new BoardConflictError();
  if (!response.ok) throw new Error("Board save failed");
  return await response.json() as BoardDocument;
};
