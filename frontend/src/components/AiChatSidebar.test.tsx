import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AiChatSidebar } from "@/components/AiChatSidebar";
import { initialData } from "@/lib/kanban";

const proposalResponse = {
  assistantText: "I can add that task.",
  proposal: {
    summary: "Add a release task",
    operations: [{ type: "create_card", id: "card-new", columnId: "backlog", title: "Prepare release", details: "Check notes." }],
  },
};

describe("AiChatSidebar", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows a proposal and only applies it after confirmation", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => proposalResponse });
    vi.stubGlobal("fetch", fetchMock);
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AiChatSidebar open boardId="board-user" board={initialData} onClose={() => undefined} onConfirm={onConfirm} />);

    await user.type(screen.getByLabelText("Message the AI assistant"), "Add a release card{enter}");
    expect(await screen.findByRole("region", { name: "AI proposed changes" })).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith("/api/boards/board-user/ai/chat", expect.objectContaining({ method: "POST" }));

    await user.click(screen.getByRole("button", { name: "Confirm and apply" }));
    expect(onConfirm).toHaveBeenCalledWith(proposalResponse.proposal.operations);
    expect(screen.queryByRole("region", { name: "AI proposed changes" })).not.toBeInTheDocument();
  });

  it("names columns and cards created earlier in the same proposal", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      assistantText: "Here is the plan.",
      proposal: {
        summary: "Archive a card",
        operations: [
          { type: "add_column", id: "col-new-uuid", title: "Archive" },
          { type: "move_card", id: "card-1", columnId: "col-new-uuid" },
          { type: "create_card", id: "card-new-uuid", columnId: "col-new-uuid", title: "Notes", details: "" },
        ],
      },
    }) }));
    const user = userEvent.setup();
    render(<AiChatSidebar open boardId="board-user" board={initialData} onClose={() => undefined} onConfirm={vi.fn()} />);
    await user.type(screen.getByLabelText("Message the AI assistant"), "Archive it{enter}");

    const review = await screen.findByRole("region", { name: "AI proposed changes" });
    expect(review).toHaveTextContent("Move “Align roadmap themes” to Archive");
    expect(review).toHaveTextContent("Add card “Notes” to Archive");
    expect(review).not.toHaveTextContent("col-new-uuid");
  });

  it("discards a proposal without applying it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => proposalResponse }));
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    render(<AiChatSidebar open boardId="board-user" board={initialData} onClose={() => undefined} onConfirm={onConfirm} />);
    await user.type(screen.getByLabelText("Message the AI assistant"), "Add a release card{enter}");
    await screen.findByRole("region", { name: "AI proposed changes" });
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "AI proposed changes" })).not.toBeInTheDocument();
  });

  it("keeps a normal answer without opening a proposal review", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ assistantText: "There are four stages.", proposal: null }) }));
    const user = userEvent.setup();
    render(<AiChatSidebar open boardId="board-user" board={initialData} onClose={() => undefined} onConfirm={vi.fn()} />);
    await user.type(screen.getByLabelText("Message the AI assistant"), "How many stages?{enter}");
    expect(await screen.findByText("There are four stages.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "AI proposed changes" })).not.toBeInTheDocument();
  });

  it("sends bounded conversation history with the next message", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ assistantText: "Board answer.", proposal: null }) });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<AiChatSidebar open boardId="board-user" board={initialData} onClose={() => undefined} onConfirm={vi.fn()} />);
    const input = screen.getByLabelText("Message the AI assistant");
    await user.type(input, "First question{enter}");
    await screen.findByText("Board answer.");
    await user.type(input, "Second question{enter}");
    await expect.poll(() => fetchMock.mock.calls.length).toBe(2);
    const request = JSON.parse(fetchMock.mock.calls[1][1].body as string) as { history: { role: string; content: string }[] };
    expect(request.history).toEqual([
      { role: "user", content: "First question" },
      { role: "assistant", content: "Board answer." },
    ]);
  });

  it("keeps the proposal visible when saving fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => proposalResponse }));
    const onConfirm = vi.fn().mockRejectedValue(new Error("save failed"));
    const user = userEvent.setup();
    render(<AiChatSidebar open boardId="board-user" board={initialData} onClose={() => undefined} onConfirm={onConfirm} />);
    await user.type(screen.getByLabelText("Message the AI assistant"), "Add a release card{enter}");
    await screen.findByRole("region", { name: "AI proposed changes" });
    await user.click(screen.getByRole("button", { name: "Confirm and apply" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save the proposed changes");
    expect(screen.getByRole("region", { name: "AI proposed changes" })).toBeInTheDocument();
  });

  it("shows a request failure and keeps the unsent text", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const user = userEvent.setup();
    render(<AiChatSidebar open boardId="board-user" board={initialData} onClose={() => undefined} onConfirm={vi.fn()} />);
    const input = screen.getByLabelText("Message the AI assistant");
    await user.type(input, "Keep this message{enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
    expect(input).toHaveValue("Keep this message");
  });
});
