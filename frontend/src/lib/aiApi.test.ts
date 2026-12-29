import { describe, expect, it } from "vitest";
import { applyProposal, type AiOperation } from "@/lib/aiApi";
import { initialData } from "@/lib/kanban";

describe("AI proposal application", () => {
  it("applies card, column, rename, move, and delete operations in order", () => {
    const operations: AiOperation[] = [
      { type: "create_card", id: "new-card", columnId: "col-backlog", title: "New task", details: "Notes" },
      { type: "update_card", id: "new-card", title: "Updated task" },
      { type: "move_card", id: "new-card", columnId: "col-done" },
      { type: "add_column", id: "col-qa", title: "QA" },
      { type: "rename_column", columnId: "col-qa", title: "Quality" },
      { type: "delete_card", id: "new-card" },
      { type: "delete_column", columnId: "col-qa" },
    ];

    const changed = applyProposal(initialData, operations);

    expect(changed.cards["new-card"]).toBeUndefined();
    expect(changed.columns.map((column) => column.id)).not.toContain("col-qa");
    expect(initialData.columns[0].cardIds).toHaveLength(2);
    expect(changed.columns[0].cardIds).toHaveLength(2);
  });

  it("moves an existing card into a column added earlier in the same proposal", () => {
    const changed = applyProposal(initialData, [
      { type: "add_column", id: "col-archive", title: "Archive" },
      { type: "move_card", id: "card-1", columnId: "col-archive" },
    ]);

    expect(changed.columns.at(-1)).toEqual({ id: "col-archive", title: "Archive", cardIds: ["card-1"] });
    expect(changed.columns[0].cardIds).not.toContain("card-1");
  });

  it("rejects invalid references and nonempty column deletion", () => {
    expect(() => applyProposal(initialData, [{ type: "move_card", id: "missing", columnId: "col-done" }])).toThrow("missing card or column");
    expect(() => applyProposal(initialData, [{ type: "delete_column", columnId: "col-backlog" }])).toThrow("empty column");
  });

  it("can safely retry the same proposal after a failed save", () => {
    const operation: AiOperation = { type: "create_card", id: "retry-card", columnId: "col-backlog", title: "Retry task", details: "Notes" };
    const locallyProposed = applyProposal(initialData, [operation]);
    const retried = applyProposal(locallyProposed, [operation]);
    expect(retried.columns[0].cardIds.filter((id) => id === "retry-card")).toHaveLength(1);
    expect(retried.cards["retry-card"]).toEqual({ id: "retry-card", title: "Retry task", details: "Notes", assigneeId: null, priority: "medium", dueDate: null });
  });
});
