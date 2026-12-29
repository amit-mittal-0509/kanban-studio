import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KanbanBoard } from "@/components/KanbanBoard";
import { BoardConflictError } from "@/lib/boardApi";
import { initialData } from "@/lib/kanban";
import type { SaveBoard } from "@/lib/useSavedBoard";
import type { Member, Role } from "@/lib/workspaceApi";

const members: Member[] = [
  { userId: "user", username: "user", name: "user", email: null, avatarUrl: null, role: "admin" },
  { userId: "mia", username: "mia", name: "Mia Chen", email: "mia@example.com", avatarUrl: null, role: "member" },
];

const renderBoard = ({ onSaveBoard = vi.fn<SaveBoard>(async (board) => board), role = "admin" as Role, onReload = undefined as (() => void) | undefined } = {}) => {
  render(
    <KanbanBoard
      boardId="board-user"
      boardName="Launch plan"
      organizationName="Acme"
      role={role}
      members={members}
      currentUserId="user"
      initialBoard={initialData}
      onSaveBoard={onSaveBoard}
      onReload={onReload}
    />,
  );
  return onSaveBoard;
};

const getFirstColumn = () => screen.getAllByTestId(/column-/i)[0];

// Answers the requests the card modal and activity panel make.
const stubFetch = (events: unknown[] = [], comments: unknown[] = []) => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/events")) return { ok: true, status: 200, json: async () => ({ events }) };
    if (url.endsWith("/comments") && init?.method === "POST") {
      const { body } = JSON.parse(init.body as string) as { body: string };
      return { ok: true, status: 201, json: async () => ({ id: 9, cardId: "card-1", body, createdAt: "2026-12-28T10:00:00+00:00", author: { userId: "user", name: "user", avatarUrl: null } }) };
    }
    if (url.endsWith("/comments")) return { ok: true, status: 200, json: async () => ({ comments }) };
    return { ok: true, status: 200, json: async () => ({ assistantText: "Renaming.", proposal: { summary: "Rename backlog", operations: [{ type: "rename_column", columnId: "col-backlog", title: "Ideas" }] } }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("KanbanBoard", () => {
  beforeEach(() => {
    stubFetch();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows the board name, organization, and five columns", () => {
    renderBoard();
    expect(screen.getByRole("heading", { level: 1, name: "Launch plan" })).toBeInTheDocument();
    expect(screen.getByText("Acme")).toBeInTheDocument();
    expect(screen.getAllByTestId(/column-/i)).toHaveLength(5);
  });

  it("offers a reload instead of a retry when the board changed elsewhere", async () => {
    const onReload = vi.fn();
    renderBoard({ onSaveBoard: vi.fn<SaveBoard>(async () => { throw new BoardConflictError(); }), onReload });
    await userEvent.type(within(getFirstColumn()).getByLabelText("Column title"), "x{Enter}");

    expect(await screen.findByRole("alert")).toHaveTextContent("changed in another tab or window");
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reload board" }));
    expect(onReload).toHaveBeenCalled();
  });

  it("offers a retry when saving fails for another reason", async () => {
    renderBoard({ onSaveBoard: vi.fn<SaveBoard>(async () => { throw new Error("offline"); }) });
    await userEvent.type(within(getFirstColumn()).getByLabelText("Column title"), "x{Enter}");

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save board");
    expect(screen.getByRole("button", { name: "Retry save" })).toBeInTheDocument();
  });

  it("saves a column rename once, on Enter or blur", async () => {
    const onSaveBoard = renderBoard();
    const input = within(getFirstColumn()).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.type(input, "New Name");
    expect(onSaveBoard).not.toHaveBeenCalled();

    await userEvent.keyboard("{Enter}");
    expect(onSaveBoard).toHaveBeenCalledTimes(1);
    expect(onSaveBoard.mock.calls[0][0].columns[0].title).toBe("New Name");
    expect(onSaveBoard.mock.calls[0][1]).toBe("user");

    await userEvent.type(within(getFirstColumn()).getByLabelText("Column title"), " again");
    await userEvent.tab();
    expect(onSaveBoard).toHaveBeenCalledTimes(2);
    expect(within(getFirstColumn()).getByLabelText("Column title")).toHaveValue("New Name again");
  });

  it("keeps the column title when the rename is empty or cancelled", async () => {
    const onSaveBoard = renderBoard();
    const input = within(getFirstColumn()).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.tab();
    expect(input).toHaveValue("Backlog");

    await userEvent.type(input, " later{Escape}");
    expect(input).toHaveValue("Backlog");
    expect(onSaveBoard).not.toHaveBeenCalled();
  });

  it("labels a confirmed AI proposal's save as AI", async () => {
    const onSaveBoard = renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "AI assistant" }));
    await userEvent.type(screen.getByLabelText("Message the AI assistant"), "Rename backlog to Ideas{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Confirm and apply" }));

    await expect.poll(() => onSaveBoard.mock.calls.length).toBe(1);
    expect(onSaveBoard.mock.calls[0][1]).toBe("ai");
  });

  it("shows recent activity with the actor and AI changes marked", async () => {
    const fetchMock = stubFetch([
      { id: 2, source: "ai", actorName: "Mia Chen", entityType: "card", entityId: "card-1", createdAt: "2026-12-28T10:00:00+00:00", action: "card_moved", details: { title: "Spec", from: "Backlog", to: "Done" } },
      { id: 1, source: "user", actorName: "user", entityType: "column", entityId: "col-backlog", createdAt: "2026-12-28T09:00:00+00:00", action: "column_renamed", details: { from: "Backlog", to: "Ideas" } },
    ]);
    renderBoard();
    expect(screen.queryByRole("region", { name: "Activity" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Activity" }));
    const items = await within(screen.getByRole("region", { name: "Activity" })).findAllByRole("listitem");
    expect(fetchMock).toHaveBeenCalledWith("/api/boards/board-user/events?limit=50", expect.anything());
    expect(items[0]).toHaveTextContent('AIMia Chen Moved card "Spec" from Backlog to Done');
    expect(items[1]).toHaveTextContent('user Renamed column "Backlog" to "Ideas"');
  });

  it("adds a card with default fields", async () => {
    const onSaveBoard = renderBoard();
    const column = getFirstColumn();
    await userEvent.click(within(column).getByRole("button", { name: /add a card/i }));
    await userEvent.type(within(column).getByPlaceholderText(/card title/i), "New card");
    await userEvent.click(within(column).getByRole("button", { name: /add card/i }));

    expect(within(column).getByText("New card")).toBeInTheDocument();
    const saved = onSaveBoard.mock.calls[0][0];
    const created = Object.values(saved.cards).find((card) => card.title === "New card");
    expect(created).toMatchObject({ assigneeId: null, priority: "medium", dueDate: null });
  });

  it("opens a card in a modal and saves every field", async () => {
    const onSaveBoard = renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "Open Align roadmap themes" }));
    const dialog = screen.getByRole("dialog", { name: "Edit card" });
    expect(within(dialog).getByLabelText("Title")).toHaveFocus();

    await userEvent.clear(within(dialog).getByLabelText("Title"));
    await userEvent.type(within(dialog).getByLabelText("Title"), "Roadmap themes");
    await userEvent.selectOptions(within(dialog).getByLabelText("Assignee"), "Mia Chen");
    await userEvent.selectOptions(within(dialog).getByLabelText("Priority"), "high");
    await userEvent.type(within(dialog).getByLabelText("Due date"), "2027-03-01");
    await userEvent.selectOptions(within(dialog).getByLabelText("Status"), "Done");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const saved = onSaveBoard.mock.calls[0][0];
    expect(saved.cards["card-1"]).toMatchObject({ title: "Roadmap themes", assigneeId: "mia", priority: "high", dueDate: "2027-03-01" });
    expect(saved.columns.find((column) => column.id === "col-done")?.cardIds.at(-1)).toBe("card-1");
    const card = screen.getByTestId("card-card-1");
    expect(card).toHaveTextContent("high");
    expect(within(card).getByTitle("Assigned to Mia Chen")).toBeInTheDocument();
  });

  it("closes the modal with Escape without saving", async () => {
    const onSaveBoard = renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "Open Align roadmap themes" }));
    await userEvent.type(screen.getByLabelText("Title"), " draft");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onSaveBoard).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Open Align roadmap themes" })).toHaveFocus();
  });

  it("deletes a card only after confirmation", async () => {
    const onSaveBoard = renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "Open Align roadmap themes" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(onSaveBoard).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    await userEvent.click(within(screen.getByRole("group", { name: "Confirm delete" })).getByRole("button", { name: "Delete card" }));
    expect(screen.queryByText("Align roadmap themes")).not.toBeInTheDocument();
    expect(onSaveBoard.mock.calls[0][0].cards["card-1"]).toBeUndefined();
  });

  it("shows and adds comments in the card modal", async () => {
    stubFetch([], [{ id: 1, cardId: "card-1", body: "Looks good", createdAt: "2026-12-28T09:00:00+00:00", author: { userId: "mia", name: "Mia Chen", avatarUrl: null } }]);
    renderBoard();
    await userEvent.click(screen.getByRole("button", { name: "Open Align roadmap themes" }));
    const comments = screen.getByRole("region", { name: "Comments" });
    expect(await within(comments).findByText("Looks good")).toBeInTheDocument();
    // Admins can delete anyone's comment.
    expect(within(comments).getByRole("button", { name: "Delete comment by Mia Chen" })).toBeInTheDocument();

    await userEvent.type(within(comments).getByLabelText("Add a comment"), "Ship it");
    await userEvent.click(within(comments).getByRole("button", { name: "Comment" }));
    expect(await within(comments).findByText("Ship it")).toBeInTheDocument();
  });

  it("is read only for viewers", async () => {
    stubFetch([], [{ id: 1, cardId: "card-1", body: "Note", createdAt: "2026-12-28T09:00:00+00:00", author: { userId: "mia", name: "Mia Chen", avatarUrl: null } }]);
    renderBoard({ role: "viewer" });
    expect(screen.getByText(/viewer · read only/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "AI assistant" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ Add column" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add a card/i })).not.toBeInTheDocument();
    expect(within(getFirstColumn()).getByLabelText("Column title")).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Open Align roadmap themes" }));
    const dialog = screen.getByRole("dialog", { name: "Align roadmap themes" });
    expect(within(dialog).getByLabelText("Title")).toBeDisabled();
    expect(within(dialog).queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Add a comment")).not.toBeInTheDocument();
    expect(await within(dialog).findByText("Note")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /Delete comment/ })).not.toBeInTheDocument();
  });
});
