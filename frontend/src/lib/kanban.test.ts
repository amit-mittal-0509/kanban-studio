import { describe, expect, it, vi } from "vitest";
import { addCard, addColumn, cardDefaults, createId, deleteCard, deleteColumn, initialData, moveCard, moveCardToColumn, renameColumn, updateCard, type Column } from "@/lib/kanban";

describe("moveCard", () => {
  const baseColumns: Column[] = [
    { id: "col-a", title: "A", cardIds: ["card-1", "card-2"] },
    { id: "col-b", title: "B", cardIds: ["card-3"] },
  ];

  it("reorders cards in the same column", () => {
    const result = moveCard(baseColumns, "card-2", "card-1");
    expect(result[0].cardIds).toEqual(["card-2", "card-1"]);
  });

  it("moves cards to another column", () => {
    const result = moveCard(baseColumns, "card-2", "card-3");
    expect(result[0].cardIds).toEqual(["card-1"]);
    expect(result[1].cardIds).toEqual(["card-2", "card-3"]);
  });

  it("drops cards to the end of a column", () => {
    const result = moveCard(baseColumns, "card-1", "col-b");
    expect(result[0].cardIds).toEqual(["card-2"]);
    expect(result[1].cardIds).toEqual(["card-3", "card-1"]);
  });
});

describe("board updates", () => {
  it("adds, updates, and deletes a card without mutating the input", () => {
    const card = { id: "card-new", title: "New", details: "", ...cardDefaults };
    const added = addCard(initialData, "col-done", card);
    expect(added.columns.at(-1)?.cardIds.at(-1)).toBe("card-new");

    const updated = updateCard(added, "card-new", { title: "Renamed" });
    expect(updated.cards["card-new"]).toEqual({ ...card, title: "Renamed" });

    const removed = deleteCard(updated, "card-new");
    expect(removed.cards["card-new"]).toBeUndefined();
    expect(removed.columns.flatMap((column) => column.cardIds)).not.toContain("card-new");
    expect(initialData.cards["card-new"]).toBeUndefined();
  });

  it("adds, renames, and deletes a column", () => {
    const added = addColumn(initialData, { id: "col-qa", title: "QA", cardIds: [] });
    const renamed = renameColumn(added, "col-qa", "Quality");
    expect(renamed.columns.at(-1)?.title).toBe("Quality");
    expect(deleteColumn(renamed, "col-qa").columns).toEqual(initialData.columns);
  });
});

describe("moveCardToColumn", () => {
  it("moves a card to the end of another column and leaves it if it is already there", () => {
    const moved = moveCardToColumn(initialData, "card-1", "col-done");
    expect(moved.columns.find((column) => column.id === "col-done")?.cardIds).toEqual(["card-7", "card-8", "card-1"]);
    expect(moved.columns[0].cardIds).toEqual(["card-2"]);
    expect(moveCardToColumn(initialData, "card-1", "col-backlog")).toBe(initialData);
  });
});

describe("createId", () => {
  it("makes unique prefixed ids without crypto.randomUUID, which plain HTTP pages lack", () => {
    const randomUUID = vi.spyOn(crypto, "randomUUID");
    const ids = new Set(Array.from({ length: 50 }, () => createId("card")));
    expect(ids.size).toBe(50);
    expect([...ids][0]).toMatch(/^card-[0-9a-f]{32}$/);
    expect(randomUUID).not.toHaveBeenCalled();
  });
});
