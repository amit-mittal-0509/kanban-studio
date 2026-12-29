import clsx from "clsx";
import { useState, type FormEvent } from "react";
import { UserAvatar } from "@/components/UserAvatar";
import type { Profile } from "@/lib/authApi";
import { isAdmin, type BoardSummary, type Organization } from "@/lib/workspaceApi";

type Props = {
  profile: Profile;
  organizations: Organization[];
  organizationId: string;
  boards: BoardSummary[];
  boardId: string | null;
  onSelectOrganization: (organizationId: string) => void;
  onSelectBoard: (boardId: string) => void;
  onCreateOrganization: (name: string) => Promise<void>;
  onCreateBoard: (name: string) => Promise<void>;
  onShowMembers: () => void;
  onLogout: () => void;
};

// A button that opens a one-field form; the form stays open with the error if creating fails.
const CreateForm = ({ label, field, onCreate }: { label: string; field: string; onCreate: (name: string) => Promise<void> }) => {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      await onCreate(name.trim());
      setOpen(false);
      setName("");
      setError("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not create it.");
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-[var(--primary-blue)] hover:bg-white/10">
        + {label}
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-2 rounded-lg bg-white/10 p-2">
      <input aria-label={field} autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={80} className="w-full rounded-md border border-white/20 bg-white/90 px-2 py-1.5 text-sm text-[var(--navy-dark)] outline-none focus:ring-2 focus:ring-[var(--accent-yellow)]" />
      {error && <p role="alert" className="text-xs text-red-200">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="rounded-md bg-[var(--secondary-purple)] px-3 py-1 text-xs font-semibold text-white">Create</button>
        <button type="button" onClick={() => { setOpen(false); setError(""); }} className="rounded-md px-3 py-1 text-xs font-semibold text-white/80">Cancel</button>
      </div>
    </form>
  );
};

export const Sidebar = ({
  profile, organizations, organizationId, boards, boardId,
  onSelectOrganization, onSelectBoard, onCreateOrganization, onCreateBoard, onShowMembers, onLogout,
}: Props) => {
  const organization = organizations.find((item) => item.id === organizationId);

  return (
    <aside className="flex shrink-0 flex-col gap-6 bg-[var(--navy-dark)] p-5 text-white lg:sticky lg:top-0 lg:h-screen lg:w-72">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-yellow)] font-display text-lg font-bold text-[var(--navy-dark)]">K</span>
        <span className="font-display text-lg font-semibold">Kanban Studio</span>
      </div>

      <div className="space-y-2">
        <label className="block text-xs font-semibold uppercase tracking-[0.2em] text-white/60">
          Organization
          <select
            value={organizationId}
            onChange={(event) => onSelectOrganization(event.target.value)}
            className="mt-2 w-full rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold normal-case tracking-normal text-white outline-none focus:ring-2 focus:ring-[var(--accent-yellow)]"
          >
            {organizations.map((item) => <option key={item.id} value={item.id} className="text-[var(--navy-dark)]">{item.name}</option>)}
          </select>
        </label>
        {organization && <p className="text-xs text-white/60">Your role: <span className="font-semibold capitalize text-white">{organization.role}</span></p>}
        <button type="button" onClick={onShowMembers} className="w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-white/90 hover:bg-white/10">Members</button>
        <CreateForm label="New organization" field="Organization name" onCreate={onCreateOrganization} />
      </div>

      <nav aria-label="Boards" className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/60">Boards</p>
        {boards.length === 0 && <p className="px-3 py-2 text-sm text-white/60">No boards yet.</p>}
        {boards.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={item.id === boardId ? "page" : undefined}
            onClick={() => onSelectBoard(item.id)}
            className={clsx(
              "block w-full truncate rounded-lg px-3 py-2 text-left text-sm font-semibold transition",
              item.id === boardId ? "bg-white text-[var(--navy-dark)]" : "text-white/90 hover:bg-white/10",
            )}
          >
            {item.name}
          </button>
        ))}
        {organization && isAdmin(organization.role) && <CreateForm label="New board" field="Board name" onCreate={onCreateBoard} />}
      </nav>

      <div className="flex items-center gap-3 border-t border-white/15 pt-4" role="group" aria-label="Signed-in user">
        <UserAvatar name={profile.name} avatarUrl={profile.avatarUrl} />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-semibold">{profile.name}</p>
          {profile.email && profile.email !== profile.name && <p className="truncate text-xs text-white/60">{profile.email}</p>}
        </div>
        <button type="button" onClick={onLogout} className="rounded-lg border border-white/25 px-3 py-1.5 text-xs font-semibold hover:bg-white/10">Log out</button>
      </div>
    </aside>
  );
};
