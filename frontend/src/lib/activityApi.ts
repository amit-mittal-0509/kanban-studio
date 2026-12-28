import type { SaveSource } from "@/lib/boardApi";

type Change = { from: string; to: string };

export type BoardEvent = { id: number; source: SaveSource; createdAt: string } & (
  | { action: "card_created"; details: { title: string; column: string } }
  | { action: "card_updated"; details: { title: string; changes: { title?: Change; details?: Change } } }
  | { action: "card_moved"; details: { title: string; from: string; to: string } }
  | { action: "card_deleted"; details: { title: string } }
  | { action: "cards_reordered"; details: { column: string } }
  | { action: "column_added"; details: { title: string } }
  | { action: "column_renamed"; details: Change }
  | { action: "column_deleted"; details: { title: string } }
  | { action: "columns_reordered"; details: { order: string[] } }
);

export const describeEvent = (event: BoardEvent): string => {
  switch (event.action) {
    case "card_created": return `Created card "${event.details.title}" in ${event.details.column}`;
    case "card_updated": {
      const { title, details } = event.details.changes;
      const parts = [title && `renamed from "${title.from}"`, details && "details changed"].filter(Boolean);
      return `Edited card "${event.details.title}" (${parts.join(", ")})`;
    }
    case "card_moved": return `Moved card "${event.details.title}" from ${event.details.from} to ${event.details.to}`;
    case "card_deleted": return `Deleted card "${event.details.title}"`;
    case "cards_reordered": return `Reordered cards in ${event.details.column}`;
    case "column_added": return `Added column "${event.details.title}"`;
    case "column_renamed": return `Renamed column "${event.details.from}" to "${event.details.to}"`;
    case "column_deleted": return `Deleted column "${event.details.title}"`;
    case "columns_reordered": return `Reordered columns: ${event.details.order.join(", ")}`;
  }
};

export const fetchEvents = async (limit = 50): Promise<BoardEvent[]> => {
  const response = await fetch(`/api/board/events?limit=${limit}`, { credentials: "include" });
  if (!response.ok) throw new Error("Activity request failed");
  return (await response.json() as { events: BoardEvent[] }).events;
};
