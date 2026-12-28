import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KanbanBoard } from "@/components/KanbanBoard";
import { describe, expect, it, vi } from "vitest";
import { BoardConflictError } from "@/lib/boardApi";
import { initialData } from "@/lib/kanban";
import type { SaveBoard } from "@/lib/useSavedBoard";

const renderBoard = () => render(<KanbanBoard initialBoard={initialData} onSaveBoard={async (board) => board} />);

const getFirstColumn = () => screen.getAllByTestId(/column-/i)[0];

describe("KanbanBoard", () => {
  it("renders five columns", () => {
    renderBoard();
    expect(screen.getAllByTestId(/column-/i)).toHaveLength(5);
  });

  it("offers a reload instead of a retry when the board changed elsewhere", async () => {
    const onReload = vi.fn();
    render(<KanbanBoard initialBoard={initialData} onSaveBoard={async () => { throw new BoardConflictError(); }} onReload={onReload} />);
    await userEvent.type(within(getFirstColumn()).getByLabelText("Column title"), "x{Enter}");

    expect(await screen.findByRole("alert")).toHaveTextContent("changed in another tab or window");
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reload board" }));
    expect(onReload).toHaveBeenCalled();
  });

  it("offers a retry when saving fails for another reason", async () => {
    render(<KanbanBoard initialBoard={initialData} onSaveBoard={async () => { throw new Error("offline"); }} />);
    await userEvent.type(within(getFirstColumn()).getByLabelText("Column title"), "x{Enter}");

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save board");
    expect(screen.getByRole("button", { name: "Retry save" })).toBeInTheDocument();
  });

  it("saves a column rename once, on Enter or blur", async () => {
    const onSaveBoard = vi.fn<SaveBoard>(async (board) => board);
    render(<KanbanBoard initialBoard={initialData} onSaveBoard={onSaveBoard} />);
    const input = within(getFirstColumn()).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.type(input, "New Name");
    expect(onSaveBoard).not.toHaveBeenCalled();

    await userEvent.keyboard("{Enter}");
    expect(onSaveBoard).toHaveBeenCalledTimes(1);
    expect(onSaveBoard.mock.calls[0][0].columns[0].title).toBe("New Name");
    expect(onSaveBoard.mock.calls[0][1]).toBe("user");

    const renamed = within(getFirstColumn()).getByLabelText("Column title");
    await userEvent.type(renamed, " again");
    await userEvent.tab();
    expect(onSaveBoard).toHaveBeenCalledTimes(2);
    expect(within(getFirstColumn()).getByLabelText("Column title")).toHaveValue("New Name again");
  });

  it("keeps the column title when the rename is empty or cancelled", async () => {
    const onSaveBoard = vi.fn<SaveBoard>(async (board) => board);
    render(<KanbanBoard initialBoard={initialData} onSaveBoard={onSaveBoard} />);
    const input = within(getFirstColumn()).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.tab();
    expect(input).toHaveValue("Backlog");

    await userEvent.type(input, " later{Escape}");
    expect(input).toHaveValue("Backlog");
    expect(onSaveBoard).not.toHaveBeenCalled();
  });

  it("labels a confirmed AI proposal's save as AI", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      assistantText: "Renaming.", proposal: { summary: "Rename backlog", operations: [{ type: "rename_column", columnId: "col-backlog", title: "Ideas" }] },
    }) }));
    const onSaveBoard = vi.fn<SaveBoard>(async (board) => board);
    render(<KanbanBoard initialBoard={initialData} onSaveBoard={onSaveBoard} />);
    await userEvent.click(screen.getByRole("button", { name: "AI assistant" }));
    await userEvent.type(screen.getByLabelText("Message the AI assistant"), "Rename backlog to Ideas{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Confirm and apply" }));

    await expect.poll(() => onSaveBoard.mock.calls.length).toBe(1);
    expect(onSaveBoard.mock.calls[0][1]).toBe("ai");
    vi.unstubAllGlobals();
  });

  it("shows recent activity with AI changes marked", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ events: [
      { id: 2, source: "ai", createdAt: "2026-12-28T10:00:00+00:00", action: "card_moved", details: { title: "Spec", from: "Backlog", to: "Done" } },
      { id: 1, source: "user", createdAt: "2026-12-28T09:00:00+00:00", action: "column_renamed", details: { from: "Backlog", to: "Ideas" } },
    ] }) });
    vi.stubGlobal("fetch", fetchMock);
    renderBoard();
    expect(screen.queryByRole("region", { name: "Activity" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Activity" }));
    const items = await within(screen.getByRole("region", { name: "Activity" })).findAllByRole("listitem");
    expect(fetchMock).toHaveBeenCalledWith("/api/board/events?limit=50", expect.anything());
    expect(items[0]).toHaveTextContent('AIMoved card "Spec" from Backlog to Done');
    expect(items[1]).toHaveTextContent('Renamed column "Backlog" to "Ideas"');
    expect(items[1]).not.toHaveTextContent("AI");
    vi.unstubAllGlobals();
  });

  it("adds and removes a card", async () => {
    renderBoard();
    const column = getFirstColumn();
    const addButton = within(column).getByRole("button", {
      name: /add a card/i,
    });
    await userEvent.click(addButton);

    const titleInput = within(column).getByPlaceholderText(/card title/i);
    await userEvent.type(titleInput, "New card");
    const detailsInput = within(column).getByPlaceholderText(/details/i);
    await userEvent.type(detailsInput, "Notes");

    await userEvent.click(within(column).getByRole("button", { name: /add card/i }));

    expect(within(column).getByText("New card")).toBeInTheDocument();

    const deleteButton = within(column).getByRole("button", {
      name: /delete new card/i,
    });
    await userEvent.click(deleteButton);

    expect(within(column).queryByText("New card")).not.toBeInTheDocument();
  });

  it("edits a card title and details", async () => {
    renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "Edit Align roadmap themes" }));
    const titleInput = screen.getByRole("textbox", { name: "Card title" });
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, "Updated roadmap themes");
    const detailsInput = screen.getByRole("textbox", { name: "Card details" });
    await userEvent.clear(detailsInput);
    await userEvent.type(detailsInput, "Updated notes");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByText("Updated roadmap themes")).toBeInTheDocument();
    expect(screen.getByText("Updated notes")).toBeInTheDocument();
  });
});
