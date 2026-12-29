import { cardDefaults, type BoardData } from "@/lib/kanban";

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type AiOperation =
  | { type: "create_card"; id: string; columnId: string; title: string; details: string }
  | { type: "update_card"; id: string; title?: string; details?: string }
  | { type: "move_card"; id: string; columnId: string }
  | { type: "delete_card"; id: string }
  | { type: "add_column"; id: string; title: string }
  | { type: "rename_column"; columnId: string; title: string }
  | { type: "delete_column"; columnId: string };

export type BoardProposal = { summary: string; operations: AiOperation[] };
export type ChatResponse = { assistantText: string; proposal: BoardProposal | null };

export const applyProposal = (board: BoardData, operations: AiOperation[]): BoardData => {
  const next = {
    columns: board.columns.map((column) => ({ ...column, cardIds: [...column.cardIds] })),
    cards: { ...board.cards },
  };

  for (const operation of operations) {
    if (operation.type === "create_card") {
      const column = next.columns.find((item) => item.id === operation.columnId);
      if (!column) throw new Error("The proposal refers to a missing column.");
      if (next.cards[operation.id]) {
        if (column.cardIds.includes(operation.id)) continue;
        throw new Error("The proposal card id is already in use.");
      }
      next.cards[operation.id] = { id: operation.id, title: operation.title, details: operation.details, ...cardDefaults };
      column.cardIds.push(operation.id);
    } else if (operation.type === "update_card") {
      const card = next.cards[operation.id];
      if (!card) throw new Error("The proposal refers to a missing card.");
      next.cards[operation.id] = {
        ...card,
        ...(operation.title !== undefined ? { title: operation.title } : {}),
        ...(operation.details !== undefined ? { details: operation.details } : {}),
      };
    } else if (operation.type === "move_card") {
      const target = next.columns.find((column) => column.id === operation.columnId);
      const source = next.columns.find((column) => column.cardIds.includes(operation.id));
      if (!target || !source) throw new Error("The proposal refers to a missing card or column.");
      if (source === target) continue;
      source.cardIds = source.cardIds.filter((id) => id !== operation.id);
      target.cardIds.push(operation.id);
    } else if (operation.type === "delete_card") {
      if (!next.cards[operation.id]) continue;
      delete next.cards[operation.id];
      next.columns = next.columns.map((column) => ({ ...column, cardIds: column.cardIds.filter((id) => id !== operation.id) }));
    } else if (operation.type === "add_column") {
      const existing = next.columns.find((column) => column.id === operation.id);
      if (existing) continue;
      next.columns.push({ id: operation.id, title: operation.title, cardIds: [] });
    } else if (operation.type === "rename_column") {
      const column = next.columns.find((item) => item.id === operation.columnId);
      if (!column) throw new Error("The proposal refers to a missing column.");
      column.title = operation.title;
    } else {
      const column = next.columns.find((item) => item.id === operation.columnId);
      if (!column) continue;
      if (column.cardIds.length) throw new Error("Only an empty column can be deleted.");
      next.columns = next.columns.filter((item) => item.id !== operation.columnId);
      if (!next.columns.length) throw new Error("A board must keep at least one column.");
    }
  }
  return next;
};

export const sendChat = async (boardId: string, message: string, history: ChatTurn[]): Promise<ChatResponse> => {
  const response = await fetch(`/api/boards/${boardId}/ai/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ message, history: history.slice(-12) }),
  });
  const payload = await response.json() as ChatResponse & { detail?: string };
  if (!response.ok) throw new Error(payload.detail || "The assistant could not respond. Try again.");
  return payload;
};
