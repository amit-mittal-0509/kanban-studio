import { afterEach, describe, expect, it, vi } from "vitest";
import { BoardConflictError, boardDocumentToState, boardStateToDocument, saveBoard, type BoardDocument } from "@/lib/boardApi";

const document: BoardDocument = {
  user: { id: "user", username: "user" },
  board: {
    id: "board-user",
    userId: "user",
    version: 4,
    columns: [
      { id: "backlog", title: "Backlog", position: 0 },
      { id: "done", title: "Done", position: 1 },
    ],
    cards: [
      { id: "second", columnId: "backlog", title: "Second", details: "B", position: 1 },
      { id: "first", columnId: "backlog", title: "First", details: "A", position: 0 },
    ],
  },
};

describe("board API conversion", () => {
  it("maps persisted positions to the frontend board order", () => {
    const state = boardDocumentToState(document);

    expect(state.columns.map((column) => column.id)).toEqual(["backlog", "done"]);
    expect(state.columns[0].cardIds).toEqual(["first", "second"]);
    expect(state.cards.first.title).toBe("First");
  });

  it("writes column and card positions from the frontend order", () => {
    const state = boardDocumentToState(document);
    state.columns[0].cardIds.reverse();
    const saved = boardStateToDocument(document.user, document.board, state);

    expect(saved.board.version).toBe(4);
    expect(saved.board.cards.map((card) => [card.id, card.position])).toEqual([
      ["second", 0],
      ["first", 1],
    ]);
  });
});

describe("saveBoard", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports a stale version as a conflict and other failures as errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: false, status: 412 }).mockResolvedValueOnce({ ok: false, status: 409 }));
    await expect(saveBoard(document)).rejects.toBeInstanceOf(BoardConflictError);
    const failure = await saveBoard(document).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(BoardConflictError);
  });

  it("labels AI saves in the URL and leaves user saves unlabelled", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => document });
    vi.stubGlobal("fetch", fetchMock);
    await saveBoard(document);
    await saveBoard(document, "ai");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/board", "/api/board?source=ai"]);
  });
});
