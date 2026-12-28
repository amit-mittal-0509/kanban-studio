import { useState } from "react";
import { UserAvatar } from "@/components/UserAvatar";
import type { Profile } from "@/lib/authApi";
import type { Column } from "@/lib/kanban";

type Props = {
  columns: Column[];
  profile?: Profile;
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
  onLogout?: () => void;
};

export const BoardHeader = ({ columns, profile, saving, saveError, conflict, aiOpen, activityOpen, onRetrySave, onReload, onAddColumn, onToggleAi, onToggleActivity, onLogout }: Props) => {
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
    <header className="flex flex-col gap-6 rounded-[32px] border border-[var(--stroke)] bg-white/80 p-8 shadow-[var(--shadow)] backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-6 lg:flex-nowrap">
        <div className="min-w-0 flex-1 basis-80">
          <p className="text-xs font-semibold uppercase tracking-[0.35em] text-[var(--gray-text)]">
            Single Board Kanban
          </p>
          <h1 className="mt-3 font-display text-4xl font-semibold text-[var(--navy-dark)]">
            Kanban Studio
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-[var(--gray-text)]">
            Keep momentum visible. Rename columns, drag cards between stages,
            and capture quick notes without getting buried in settings.
          </p>
        </div>
        <div className="shrink-0 rounded-2xl border border-[var(--stroke)] bg-[var(--surface)] px-5 py-4">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[var(--gray-text)]">
            Focus
          </p>
          <p className="mt-2 text-lg font-semibold text-[var(--primary-blue)]">
            One board. {columns.length} columns.
          </p>
        </div>
        {/* One block, so the account and the actions wrap together instead of one by one. */}
        <div className="ml-auto flex shrink-0 flex-col items-end gap-4">
          <div className="flex items-center gap-4">
            {profile && (
              <div className="flex items-center gap-3" aria-label="Signed-in user" role="group">
                <UserAvatar name={profile.name} avatarUrl={profile.avatarUrl} />
                <div className="leading-tight">
                  <p className="text-sm font-semibold text-[var(--navy-dark)]">{profile.name}</p>
                  {profile.email && profile.email !== profile.name && <p className="text-xs text-[var(--gray-text)]">{profile.email}</p>}
                </div>
              </div>
            )}
            {onLogout && (
              <button
                className="rounded-xl border border-[var(--stroke)] px-4 py-2 text-sm font-semibold text-[var(--navy-dark)] transition hover:border-[var(--secondary-purple)] hover:text-[var(--secondary-purple)]"
                onClick={onLogout}
                type="button"
              >
                Log out
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button type="button" aria-expanded={activityOpen} aria-controls="activity-panel" onClick={onToggleActivity} className="rounded-xl border border-[var(--stroke)] px-4 py-3 text-sm font-semibold text-[var(--primary-blue)]">{activityOpen ? "Hide activity" : "Activity"}</button>
            <button type="button" aria-expanded={aiOpen} aria-controls="ai-chat-panel" onClick={onToggleAi} className="rounded-xl bg-[var(--secondary-purple)] px-4 py-3 text-sm font-semibold text-white">{aiOpen ? "Close AI assistant" : "AI assistant"}</button>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        <span role="status" data-testid="save-status" className="text-sm text-[var(--gray-text)]">{saving ? "Saving board…" : saveError ? "" : "Saved"}</span>
        {saveError && conflict && <><span role="alert" className="text-sm text-red-700">This board changed in another tab or window. Reload to see the latest version; changes made here since then will be lost.</span>{onReload && <button type="button" onClick={onReload} className="text-sm font-semibold text-[var(--primary-blue)]">Reload board</button>}</>}
        {saveError && !conflict && <><span role="alert" className="text-sm text-red-700">Could not save board. Your changes are still here.</span><button type="button" onClick={onRetrySave} className="text-sm font-semibold text-[var(--primary-blue)]">Retry save</button></>}
        {addingColumn ? <><input aria-label="New column title" value={newColumnTitle} onChange={(event) => setNewColumnTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") handleAddColumn(); }} className="rounded-xl border px-3 py-2" /><button type="button" onClick={handleAddColumn}>Create column</button><button type="button" onClick={closeColumnForm}>Cancel</button></> : <button type="button" onClick={() => setAddingColumn(true)} className="rounded-full border px-4 py-2 text-sm font-semibold text-[var(--primary-blue)]">Add column</button>}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        {columns.map((column) => (
          <div
            key={column.id}
            className="flex items-center gap-2 rounded-full border border-[var(--stroke)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--navy-dark)]"
          >
            <span className="h-2 w-2 rounded-full bg-[var(--accent-yellow)]" />
            {column.title}
          </div>
        ))}
      </div>
    </header>
  );
};
