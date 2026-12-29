import clsx from "clsx";
import type { ReactNode } from "react";
import { UserAvatar } from "@/components/UserAvatar";
import type { Card, Priority } from "@/lib/kanban";
import type { Member } from "@/lib/workspaceApi";

export const priorityStyles: Record<Priority, string> = {
  low: "bg-slate-100 text-slate-600",
  medium: "bg-sky-100 text-sky-800",
  high: "bg-amber-100 text-amber-800",
  urgent: "bg-red-100 text-red-700",
};

// Today's date as YYYY-MM-DD in the user's time zone, comparable with card due dates.
export const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

export const formatDate = (isoDate: string) =>
  new Date(`${isoDate}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

type FaceProps = { card: Card; assignee?: Member; title?: ReactNode };

// What a card shows on the board: priority, title, a short summary, due date, and assignee.
export const CardFace = ({ card, assignee, title }: FaceProps) => {
  const overdue = card.dueDate !== null && card.dueDate < today();
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className={clsx("rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide", priorityStyles[card.priority])}>
          {card.priority}
        </span>
        {assignee && (
          <span title={`Assigned to ${assignee.name}`} className="shrink-0">
            <UserAvatar name={assignee.name} avatarUrl={assignee.avatarUrl} size="sm" />
          </span>
        )}
      </div>
      <h4 className="mt-2 font-display text-[15px] font-semibold leading-snug text-[var(--navy-dark)]">{title ?? card.title}</h4>
      {card.details && <p className="mt-1 line-clamp-2 text-sm leading-6 text-[var(--gray-text)]">{card.details}</p>}
      {card.dueDate && (
        <p className={clsx("mt-3 inline-flex rounded-md px-2 py-0.5 text-xs font-semibold", overdue ? "bg-red-50 text-red-700" : "bg-[var(--surface)] text-[var(--gray-text)]")}>
          {overdue ? "Overdue · " : "Due "}{formatDate(card.dueDate)}
        </p>
      )}
    </>
  );
};

export const KanbanCardPreview = ({ card, assignee }: { card: Card; assignee?: Member }) => (
  <article className="rounded-2xl border border-[var(--stroke)] bg-white p-4 shadow-[0_18px_32px_rgba(3,33,71,0.16)]">
    <CardFace card={card} assignee={assignee} />
  </article>
);
