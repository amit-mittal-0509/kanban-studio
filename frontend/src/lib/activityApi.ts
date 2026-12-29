import type { SaveSource } from "@/lib/boardApi";
import { request } from "@/lib/http";

type Change = { from: string | null; to: string | null };

export type BoardEvent = { id: number; source: SaveSource; createdAt: string; actorName: string; entityType: "board" | "card" | "column"; entityId: string } & (
  | { action: "card_created"; details: { title: string; column: string } }
  | { action: "card_updated"; details: { title: string; changes: Partial<Record<"title" | "details" | "assigneeId" | "priority" | "dueDate", Change>> } }
  | { action: "card_moved"; details: { title: string; from: string; to: string } }
  | { action: "card_deleted"; details: { title: string } }
  | { action: "cards_reordered"; details: { column: string } }
  | { action: "column_added"; details: { title: string } }
  | { action: "column_renamed"; details: { from: string; to: string } }
  | { action: "column_deleted"; details: { title: string } }
  | { action: "columns_reordered"; details: { order: string[] } }
  | { action: "comment_added"; details: { title: string; excerpt: string } }
);

const describeChanges = (changes: Extract<BoardEvent, { action: "card_updated" }>["details"]["changes"]) =>
  [
    changes.title && `renamed from "${changes.title.from}"`,
    changes.details && "details changed",
    changes.assigneeId && (changes.assigneeId.to ? `assigned to ${changes.assigneeId.to}` : "unassigned"),
    changes.priority && `priority ${changes.priority.to}`,
    changes.dueDate && (changes.dueDate.to ? `due ${changes.dueDate.to}` : "due date removed"),
  ].filter(Boolean).join(", ");

export const describeEvent = (event: BoardEvent): string => {
  switch (event.action) {
    case "card_created": return `Created card "${event.details.title}" in ${event.details.column}`;
    case "card_updated": return `Edited card "${event.details.title}" (${describeChanges(event.details.changes)})`;
    case "comment_added": return `Commented on "${event.details.title}": ${event.details.excerpt}`;
    case "card_moved": return `Moved card "${event.details.title}" from ${event.details.from} to ${event.details.to}`;
    case "card_deleted": return `Deleted card "${event.details.title}"`;
    case "cards_reordered": return `Reordered cards in ${event.details.column}`;
    case "column_added": return `Added column "${event.details.title}"`;
    case "column_renamed": return `Renamed column "${event.details.from}" to "${event.details.to}"`;
    case "column_deleted": return `Deleted column "${event.details.title}"`;
    case "columns_reordered": return `Reordered columns: ${event.details.order.join(", ")}`;
  }
};

export const fetchEvents = async (boardId: string, limit = 50): Promise<BoardEvent[]> => {
  return (await request<{ events: BoardEvent[] }>(`/api/boards/${boardId}/events?limit=${limit}`)).events;
};
