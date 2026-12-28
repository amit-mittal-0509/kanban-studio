import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KanbanBoard } from "@/components/KanbanBoard";
import { vi } from "vitest";
import { BoardConflictError } from "@/lib/boardApi";
import { initialData } from "@/lib/kanban";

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
    await userEvent.type(within(getFirstColumn()).getByLabelText("Column title"), "x");

    expect(await screen.findByRole("alert")).toHaveTextContent("changed in another tab or window");
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reload board" }));
    expect(onReload).toHaveBeenCalled();
  });

  it("offers a retry when saving fails for another reason", async () => {
    render(<KanbanBoard initialBoard={initialData} onSaveBoard={async () => { throw new Error("offline"); }} />);
    await userEvent.type(within(getFirstColumn()).getByLabelText("Column title"), "x");

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save board");
    expect(screen.getByRole("button", { name: "Retry save" })).toBeInTheDocument();
  });

  it("renames a column", async () => {
    renderBoard();
    const column = getFirstColumn();
    const input = within(column).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.type(input, "New Name");
    expect(input).toHaveValue("New Name");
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
