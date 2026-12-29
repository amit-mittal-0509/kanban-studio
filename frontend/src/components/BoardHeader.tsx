import { useState } from "react";
import type { Column } from "@/lib/kanban";
import type { Role } from "@/lib/workspaceApi";

type Props = {
  boardName: string;
  organizationName: string;
  role: Role;
  columns: Column[];
  cardCount: number;
  readOnly: boolean;
  saving: boolean;
  saveError: boolean;
  conflict: boolean;
  aiOpen: boolean;
  activityOpen: boolean;
  onRetrySave: () => void;
  onReload?: () => void;
  onAddColumn: (title: string) => void;
  onToggleAi: () => void;
  onToggleActivity: () => void;
};

export const BoardHeader = ({
  boardName, organizationName, role, columns, cardCount, readOnly, saving, saveError, conflict, aiOpen, activityOpen,
  onRetrySave, onReload, onAddColumn, onToggleAi, onToggleActivity,
}: Props) => {
  const [newColumnTitle, setNewColumnTitle] = useState("");
  const [addingColumn, setAddingColumn] = useState(false);

  const closeColumnForm = () => {
    setAddingColumn(false);
    setNewColumnTitle("");
  };

  const handleAddColumn = () => {
    const title = newColumnTitle.trim();
    if (!title) return;
    onAddColumn(title);
    closeColumnForm();
  };

  return (
    <header className="flex flex-col gap-4 border-b border-[var(--stroke)] pb-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[var(--gray-text)]">{organizationName}</p>
          <h1 className="mt-1 truncate font-display text-3xl font-semibold text-[var(--navy-dark)]">{boardName}</h1>
          <p className="mt-1 text-sm text-[var(--gray-text)]">
            {columns.length} columns · {cardCount} cards
            {readOnly && <span className="ml-2 rounded-full bg-[var(--surface)] px-2 py-0.5 text-xs font-semibold capitalize text-[var(--navy-dark)]">{role} · read only</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span role="status" data-testid="save-status" className="text-sm text-[var(--gray-text)]">{saving ? "Saving…" : saveError ? "" : "Saved"}</span>
          <button type="button" aria-expanded={activityOpen} aria-controls="activity-panel" onClick={onToggleActivity} className="rounded-xl border border-[var(--stroke)] bg-white px-4 py-2.5 text-sm font-semibold text-[var(--primary-blue)]">{activityOpen ? "Hide activity" : "Activity"}</button>
          {!readOnly && <button type="button" aria-expanded={aiOpen} aria-controls="ai-chat-panel" onClick={onToggleAi} className="rounded-xl bg-[var(--secondary-purple)] px-4 py-2.5 text-sm font-semibold text-white">{aiOpen ? "Close AI assistant" : "AI assistant"}</button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        {saveError && conflict && <><span role="alert" className="text-sm text-red-700">This board changed in another tab or window. Reload to see the latest version; changes made here since then will be lost.</span>{onReload && <button type="button" onClick={onReload} className="text-sm font-semibold text-[var(--primary-blue)]">Reload board</button>}</>}
        {saveError && !conflict && <><span role="alert" className="text-sm text-red-700">Could not save board. Your changes are still here.</span><button type="button" onClick={onRetrySave} className="text-sm font-semibold text-[var(--primary-blue)]">Retry save</button></>}
        {!readOnly && (addingColumn ? (
          <>
            <input aria-label="New column title" autoFocus value={newColumnTitle} onChange={(event) => setNewColumnTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") handleAddColumn(); if (event.key === "Escape") closeColumnForm(); }} maxLength={80} className="rounded-lg border border-[var(--stroke)] px-3 py-1.5 text-sm" />
            <button type="button" onClick={handleAddColumn} className="text-sm font-semibold text-[var(--primary-blue)]">Create column</button>
            <button type="button" onClick={closeColumnForm} className="text-sm text-[var(--gray-text)]">Cancel</button>
          </>
        ) : (
          <button type="button" onClick={() => setAddingColumn(true)} className="rounded-full border border-[var(--stroke)] bg-white px-4 py-1.5 text-sm font-semibold text-[var(--primary-blue)]">+ Add column</button>
        ))}
      </div>
    </header>
  );
};
