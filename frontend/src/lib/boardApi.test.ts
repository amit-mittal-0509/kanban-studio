import { afterEach, describe, expect, it, vi } from "vitest";
import { BoardConflictError, boardDocumentToState, boardStateToUpdate, saveBoard, type BoardDocument } from "@/lib/boardApi";

const stored = (id: string, title: string, position: number, fields: Partial<BoardDocument["cards"][number]> = {}) => ({
  id, columnId: "backlog", title, details: "", position, assigneeId: null, priority: "medium" as const, dueDate: null, ...fields,
});

const document: BoardDocument = {
  id: "board-user",
  organizationId: "org-user",
  name: "My board",
  version: 4,
  role: "admin",
  columns: [
    { id: "backlog", title: "Backlog", position: 0 },
    { id: "done", title: "Done", position: 1 },
  ],
  cards: [
    stored("second", "Second", 1),
    stored("first", "First", 0, { assigneeId: "user", priority: "urgent", dueDate: "2027-01-31" }),
  ],
};

describe("board API conversion", () => {
  it("maps persisted positions to the frontend board order and keeps card fields", () => {
    const state = boardDocumentToState(document);

    expect(state.columns.map((column) => column.id)).toEqual(["backlog", "done"]);
    expect(state.columns[0].cardIds).toEqual(["first", "second"]);
    expect(state.cards.first).toEqual({ id: "first", title: "First", details: "", assigneeId: "user", priority: "urgent", dueDate: "2027-01-31" });
  });

  it("writes column and card positions from the frontend order", () => {
    const state = boardDocumentToState(document);
    state.columns[0].cardIds.reverse();
    const update = boardStateToUpdate(4, state);

    expect(update.version).toBe(4);
    expect(update.cards.map((card) => [card.id, card.columnId, card.position])).toEqual([
      ["second", "backlog", 0],
      ["first", "backlog", 1],
    ]);
    expect(update.cards[1]).toMatchObject({ assigneeId: "user", priority: "urgent", dueDate: "2027-01-31" });
  });
});

describe("saveBoard", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports a stale version as a conflict and other failures with the server message", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 412, json: async () => ({ detail: "stale" }) })
      .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ detail: "Board contains an id or position already in use" }) }));
    await expect(saveBoard("board-user", boardStateToUpdate(4, boardDocumentToState(document)))).rejects.toBeInstanceOf(BoardConflictError);
    const failure = await saveBoard("board-user", boardStateToUpdate(4, boardDocumentToState(document))).catch((error: unknown) => error);
    expect(failure).not.toBeInstanceOf(BoardConflictError);
    expect((failure as Error).message).toBe("Board contains an id or position already in use");
  });

  it("labels AI saves in the URL and leaves user saves unlabelled", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => document });
    vi.stubGlobal("fetch", fetchMock);
    const update = boardStateToUpdate(4, boardDocumentToState(document));
    await saveBoard("board-user", update);
    await saveBoard("board-user", update, "ai");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/boards/board-user", "/api/boards/board-user?source=ai"]);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "PUT" });
  });
});
