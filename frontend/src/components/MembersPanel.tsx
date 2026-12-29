import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/Modal";
import { UserAvatar } from "@/components/UserAvatar";
import { addMember, changeRole, fetchMembers, isAdmin, removeMember, type Member, type Organization, type Role } from "@/lib/workspaceApi";

type Props = {
  organization: Organization;
  currentUserId: string;
  onClose: () => void;
  // Called after the signed-in user leaves the organization.
  onLeft: () => void;
};

const roles: Role[] = ["admin", "member", "viewer"];
const roleHelp: Record<Role, string> = {
  admin: "Manages members and boards",
  member: "Edits boards and comments",
  viewer: "Read only",
};

const message = (failure: unknown) => (failure instanceof Error ? failure.message : "Something went wrong. Try again.");

export const MembersPanel = ({ organization, currentUserId, onClose, onLeft }: Props) => {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [error, setError] = useState("");
  const admin = isAdmin(organization.role);

  useEffect(() => {
    let active = true;
    fetchMembers(organization.id).then((loaded) => {
      if (active) setMembers(loaded);
    }).catch((failure: unknown) => {
      if (active) setError(message(failure));
    });
    return () => {
      active = false;
    };
  }, [organization.id]);

  const run = async (action: () => Promise<void>) => {
    setError("");
    try {
      await action();
      setMembers(await fetchMembers(organization.id));
    } catch (failure) {
      setError(message(failure));
    }
  };

  const invite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!identifier.trim()) return;
    void run(async () => {
      await addMember(organization.id, identifier.trim(), role);
      setIdentifier("");
    });
  };

  const remove = (member: Member) => {
    if (member.userId === currentUserId) {
      setError("");
      removeMember(organization.id, member.userId).then(onLeft).catch((failure: unknown) => setError(message(failure)));
      return;
    }
    void run(() => removeMember(organization.id, member.userId));
  };

  return (
    <Modal title={`Members of ${organization.name}`} onClose={onClose}>
      {admin && (
        <form onSubmit={invite} className="mb-6 flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-xs font-semibold text-[var(--gray-text)]">
            Add by username or email
            <input value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="Someone who has signed up" className="mt-1 w-full rounded-lg border border-[var(--stroke)] px-3 py-2 text-sm text-[var(--navy-dark)] outline-none focus:border-[var(--primary-blue)]" />
          </label>
          <label className="text-xs font-semibold text-[var(--gray-text)]">
            Role
            <select aria-label="New member role" value={role} onChange={(event) => setRole(event.target.value as Role)} className="mt-1 block rounded-lg border border-[var(--stroke)] px-2 py-2 text-sm capitalize text-[var(--navy-dark)]">
              {roles.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <button type="submit" className="rounded-lg bg-[var(--secondary-purple)] px-4 py-2 text-sm font-semibold text-white">Add member</button>
        </form>
      )}
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!members && !error && <p role="status" className="text-sm text-[var(--gray-text)]">Loading members…</p>}
      <ul className="divide-y divide-[var(--stroke)]">
        {members?.map((member) => (
          <li key={member.userId} className="flex flex-wrap items-center gap-3 py-3">
            <UserAvatar name={member.name} avatarUrl={member.avatarUrl} />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-semibold text-[var(--navy-dark)]">{member.name}{member.userId === currentUserId && " (you)"}</p>
              <p className="truncate text-xs text-[var(--gray-text)]">{member.email ?? member.username}</p>
            </div>
            {admin ? (
              <select
                aria-label={`Role of ${member.name}`}
                value={member.role}
                onChange={(event) => void run(() => changeRole(organization.id, member.userId, event.target.value as Role))}
                className="rounded-lg border border-[var(--stroke)] px-2 py-1.5 text-sm capitalize text-[var(--navy-dark)]"
              >
                {roles.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            ) : (
              <span title={roleHelp[member.role]} className="rounded-full bg-[var(--surface)] px-3 py-1 text-xs font-semibold capitalize text-[var(--navy-dark)]">{member.role}</span>
            )}
            {(admin || member.userId === currentUserId) && (
              <button type="button" onClick={() => remove(member)} className="text-xs font-semibold text-[var(--gray-text)] hover:text-red-700">
                {member.userId === currentUserId ? "Leave" : "Remove"}
              </button>
            )}
          </li>
        ))}
      </ul>
      <dl className="mt-6 grid gap-1 text-xs text-[var(--gray-text)]">
        {roles.map((item) => <div key={item}><dt className="inline font-semibold capitalize text-[var(--navy-dark)]">{item}:</dt> <dd className="inline">{roleHelp[item]}</dd></div>)}
      </dl>
    </Modal>
  );
};
