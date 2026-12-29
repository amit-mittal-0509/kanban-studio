"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { sendChat, type AiOperation, type BoardProposal, type ChatTurn } from "@/lib/aiApi";
import type { BoardData } from "@/lib/kanban";

type Props = {
  boardId: string;
  open: boolean;
  board: BoardData;
  onClose: () => void;
  onConfirm: (operations: AiOperation[]) => Promise<void>;
};

const operationLabel = (operation: AiOperation, names: Map<string, string>) => {
  const card = "id" in operation ? names.get(operation.id) ?? operation.id : "";
  const column = "columnId" in operation ? names.get(operation.columnId) ?? operation.columnId : "";
  switch (operation.type) {
    case "create_card": return `Add card “${operation.title}” to ${column}`;
    case "update_card": return `Update “${card}”${operation.title ? ` to “${operation.title}”` : ""}`;
    case "move_card": return `Move “${card}” to ${column}`;
    case "delete_card": return `Delete “${card}”`;
    case "add_column": return `Add column “${operation.title}”`;
    case "rename_column": return `Rename “${column}” to “${operation.title}”`;
    case "delete_column": return `Delete “${column}” column`;
  }
};

// Labels each operation using names as they are at that step, so items created or renamed
// earlier in the same proposal show their names instead of ids.
const operationLabels = (operations: AiOperation[], board: BoardData) => {
  const names = new Map<string, string>([
    ...board.columns.map((column) => [column.id, column.title] as const),
    ...Object.values(board.cards).map((card) => [card.id, card.title] as const),
  ]);
  return operations.map((operation) => {
    const label = operationLabel(operation, names);
    if (operation.type === "create_card" || operation.type === "add_column") names.set(operation.id, operation.title);
    if (operation.type === "rename_column") names.set(operation.columnId, operation.title);
    if (operation.type === "update_card" && operation.title) names.set(operation.id, operation.title);
    return label;
  });
};

export const AiChatSidebar = ({ open, boardId, board, onClose, onConfirm }: Props) => {
  const [history, setHistory] = useState<ChatTurn[]>([]);
  const [message, setMessage] = useState("");
  const [proposal, setProposal] = useState<BoardProposal | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const prompt = message.trim();
    if (!prompt || busy || proposal) return;
    setBusy(true);
    setError("");
    try {
      const payload = await sendChat(boardId, prompt, history);
      const turns: ChatTurn[] = [
        { role: "user", content: prompt },
        { role: "assistant", content: payload.assistantText },
      ];
      setHistory((previous) => [...previous, ...turns].slice(-24));
      setMessage("");
      setProposal(payload.proposal);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The assistant could not respond. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const confirmProposal = async () => {
    if (!proposal || busy) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm(proposal.operations);
      setProposal(null);
    } catch {
      setError("Could not save the proposed changes. You can retry or discard them.");
    } finally {
      setBusy(false);
    }
  };

  const handleMessageKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <>
      {open && <button type="button" aria-label="Close AI assistant" onClick={onClose} className="fixed inset-0 z-40 bg-black/25 lg:hidden" />}
      <aside id="ai-chat-panel" aria-label="AI project assistant" hidden={!open} className="fixed inset-y-3 right-3 z-50 flex w-[min(420px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-3xl border border-[var(--stroke)] bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--stroke)] px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[var(--navy-dark)]">AI project assistant</h2>
            <p className="mt-1 text-xs text-[var(--gray-text)]">Board changes wait for your confirmation.</p>
          </div>
          <button type="button" aria-label="Close AI assistant" onClick={onClose} className="rounded-full border px-3 py-2 text-sm">Close</button>
        </header>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4" role="log" aria-live="polite" aria-label="Conversation">
          {history.length === 0 && <p className="rounded-2xl bg-[var(--surface)] p-4 text-sm text-[var(--gray-text)]">Ask about the board or suggest a change. I’ll show proposed changes here for your review.</p>}
          {history.map((turn, index) => <p key={`${index}-${turn.role}`} className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm ${turn.role === "user" ? "ml-auto bg-[var(--primary-blue)] text-white" : "bg-[var(--surface)] text-[var(--navy-dark)]"}`}><span className="sr-only">{turn.role === "user" ? "You: " : "Assistant: "}</span>{turn.content}</p>)}
        </div>
        {proposal && <section aria-label="AI proposed changes" className="mx-4 mb-3 rounded-2xl border border-[var(--accent-yellow)] bg-amber-50 p-4">
          <h3 className="font-semibold">Review proposed changes</h3>
          <p className="mt-1 text-sm">{proposal.summary}</p>
          <ul className="mt-3 list-inside list-disc space-y-1 text-sm">{operationLabels(proposal.operations, board).map((label, index) => <li key={`${proposal.operations[index].type}-${index}`}>{label}</li>)}</ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={confirmProposal} className="rounded-xl bg-[var(--secondary-purple)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Applying…" : "Confirm and apply"}</button>
            <button type="button" disabled={busy} onClick={() => { setProposal(null); setError(""); }} className="rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-60">Discard</button>
          </div>
        </section>}
        {error && <p role="alert" className="mx-4 mb-2 text-sm text-red-700">{error}</p>}
        <form onSubmit={sendMessage} className="border-t border-[var(--stroke)] p-4">
          <label htmlFor="ai-message" className="sr-only">Message the AI assistant</label>
          <textarea id="ai-message" value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={handleMessageKey} maxLength={2000} rows={3} disabled={busy || !!proposal} placeholder="Ask about your board…" className="w-full resize-none rounded-2xl border border-[var(--stroke)] p-3 text-sm outline-none focus:border-[var(--primary-blue)] disabled:bg-[var(--surface)]" />
          <div className="mt-2 flex items-center justify-between">
            <span className="text-xs text-[var(--gray-text)]">Enter to send · Shift+Enter for a new line</span>
            <button type="submit" disabled={busy || !!proposal || !message.trim()} className="rounded-xl bg-[var(--secondary-purple)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy && !proposal ? "Sending…" : "Send"}</button>
          </div>
        </form>
      </aside>
    </>
  );
};
