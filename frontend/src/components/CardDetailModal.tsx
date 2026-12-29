import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/Modal";
import { UserAvatar } from "@/components/UserAvatar";
import { describeEvent, fetchEvents, type BoardEvent } from "@/lib/activityApi";
import { priorities, type Card, type Column, type Priority } from "@/lib/kanban";
import { addComment, deleteComment, fetchComments, type Comment, type Member } from "@/lib/workspaceApi";

export type CardChanges = Omit<Card, "id">;

type Props = {
  boardId: string;
  card: Card;
  columnId: string;
  columns: Column[];
  members: Member[];
  readOnly: boolean;
  currentUserId: string;
  canModerate: boolean;
  onSave: (changes: CardChanges, columnId: string) => void;
  onDelete: () => void;
  onClose: () => void;
};

const fieldClass = "mt-1 w-full rounded-lg border border-[var(--stroke)] bg-white px-3 py-2 text-sm text-[var(--navy-dark)] outline-none focus:border-[var(--primary-blue)] focus:ring-2 focus:ring-[var(--primary-blue)]/20 disabled:bg-[var(--surface)]";
const labelClass = "block text-xs font-semibold uppercase tracking-[0.15em] text-[var(--gray-text)]";

const formatTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export const CardDetailModal = ({
  boardId, card, columnId, columns, members, readOnly, currentUserId, canModerate, onSave, onDelete, onClose,
}: Props) => {
  const [draft, setDraft] = useState<CardChanges>({
    title: card.title, details: card.details, assigneeId: card.assigneeId, priority: card.priority, dueDate: card.dueDate,
  });
  const [draftColumn, setDraftColumn] = useState(columnId);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [history, setHistory] = useState<BoardEvent[]>([]);
  const [newComment, setNewComment] = useState("");
  const [commentError, setCommentError] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    let active = true;
    fetchComments(boardId, card.id).then((loaded) => {
      if (active) setComments(loaded);
    }).catch(() => {
      if (active) setCommentError("Could not load comments.");
    });
    fetchEvents(boardId, 200).then((events) => {
      if (active) setHistory(events.filter((event) => event.entityType === "card" && event.entityId === card.id).slice(0, 10));
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [boardId, card.id]);

  const update = <Field extends keyof CardChanges>(field: Field, value: CardChanges[Field]) =>
    setDraft((current) => ({ ...current, [field]: value }));

  const changed = draftColumn !== columnId || (Object.keys(draft) as (keyof CardChanges)[]).some((field) => draft[field] !== card[field]);

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.title.trim()) return;
    onSave({ ...draft, title: draft.title.trim(), details: draft.details.trim() }, draftColumn);
    onClose();
  };

  const postComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = newComment.trim();
    if (!body) return;
    setCommentError("");
    try {
      const created = await addComment(boardId, card.id, body);
      setComments((current) => [...(current ?? []), created]);
      setNewComment("");
    } catch (failure) {
      setCommentError(failure instanceof Error ? failure.message : "Could not add the comment.");
    }
  };

  const removeComment = async (comment: Comment) => {
    setCommentError("");
    try {
      await deleteComment(boardId, comment.id);
      setComments((current) => current?.filter((item) => item.id !== comment.id) ?? null);
    } catch (failure) {
      setCommentError(failure instanceof Error ? failure.message : "Could not delete the comment.");
    }
  };

  return (
    <Modal title={readOnly ? card.title : "Edit card"} onClose={onClose} wide>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0 space-y-8">
          <form id="card-form" onSubmit={save} className="space-y-5">
            <label className={labelClass}>
              Title
              <input data-autofocus required maxLength={200} disabled={readOnly} value={draft.title} onChange={(event) => update("title", event.target.value)} className={`${fieldClass} font-display text-lg font-semibold`} />
            </label>
            <label className={labelClass}>
              Description
              <textarea rows={6} maxLength={10000} disabled={readOnly} value={draft.details} onChange={(event) => update("details", event.target.value)} placeholder="Add more detail, acceptance criteria, or links." className={`${fieldClass} leading-6`} />
            </label>
          </form>

          <section aria-label="Comments">
            <h3 className="text-sm font-semibold text-[var(--navy-dark)]">Comments</h3>
            {commentError && <p role="alert" className="mt-2 text-sm text-red-700">{commentError}</p>}
            {comments === null && !commentError && <p className="mt-2 text-sm text-[var(--gray-text)]">Loading comments…</p>}
            {comments?.length === 0 && <p className="mt-2 text-sm text-[var(--gray-text)]">No comments yet.</p>}
            <ol className="mt-3 space-y-4">
              {comments?.map((comment) => (
                <li key={comment.id} className="flex gap-3">
                  <UserAvatar name={comment.author.name} avatarUrl={comment.author.avatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[var(--gray-text)]">
                      <span className="font-semibold text-[var(--navy-dark)]">{comment.author.name}</span> · <time dateTime={comment.createdAt}>{formatTime(comment.createdAt)}</time>
                      {(comment.author.userId === currentUserId || canModerate) && (
                        <button type="button" onClick={() => void removeComment(comment)} aria-label={`Delete comment by ${comment.author.name}`} className="ml-2 font-semibold hover:text-red-700">Delete</button>
                      )}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-[var(--navy-dark)]">{comment.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            {!readOnly && (
              <form onSubmit={postComment} className="mt-4 space-y-2">
                <label className="sr-only" htmlFor="new-comment">Add a comment</label>
                <textarea id="new-comment" rows={3} maxLength={5000} value={newComment} onChange={(event) => setNewComment(event.target.value)} placeholder="Write a comment…" className={fieldClass} />
                <button type="submit" disabled={!newComment.trim()} className="rounded-lg bg-[var(--primary-blue)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Comment</button>
              </form>
            )}
          </section>

          {history.length > 0 && (
            <section aria-label="Card history">
              <h3 className="text-sm font-semibold text-[var(--navy-dark)]">History</h3>
              <ol className="mt-3 space-y-2 text-xs text-[var(--gray-text)]">
                {history.map((event) => (
                  <li key={event.id}>
                    <time dateTime={event.createdAt}>{formatTime(event.createdAt)}</time> · <span className="font-semibold text-[var(--navy-dark)]">{event.actorName}</span>{event.source === "ai" && " (AI)"} · {describeEvent(event)}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <aside className="space-y-5 lg:border-l lg:border-[var(--stroke)] lg:pl-6">
          <label className={labelClass}>
            Status
            <select form="card-form" disabled={readOnly} value={draftColumn} onChange={(event) => setDraftColumn(event.target.value)} className={fieldClass}>
              {columns.map((column) => <option key={column.id} value={column.id}>{column.title}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Assignee
            <select form="card-form" disabled={readOnly} value={draft.assigneeId ?? ""} onChange={(event) => update("assigneeId", event.target.value || null)} className={fieldClass}>
              <option value="">Unassigned</option>
              {members.map((member) => <option key={member.userId} value={member.userId}>{member.name}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Priority
            <select form="card-form" disabled={readOnly} value={draft.priority} onChange={(event) => update("priority", event.target.value as Priority)} className={`${fieldClass} capitalize`}>
              {priorities.map((priority) => <option key={priority} value={priority}>{priority}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Due date
            <input form="card-form" type="date" disabled={readOnly} value={draft.dueDate ?? ""} onChange={(event) => update("dueDate", event.target.value || null)} className={fieldClass} />
          </label>

          {!readOnly && (
            <div className="space-y-3 border-t border-[var(--stroke)] pt-5">
              <button type="submit" form="card-form" disabled={!changed} className="w-full rounded-lg bg-[var(--secondary-purple)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {changed ? "Save changes" : "No changes"}
              </button>
              {confirmingDelete ? (
                <div role="group" aria-label="Confirm delete" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  <p>Delete this card and its comments? This cannot be undone.</p>
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => { onDelete(); onClose(); }} className="rounded-md bg-red-700 px-3 py-1.5 text-xs font-semibold text-white">Delete card</button>
                    <button type="button" onClick={() => setConfirmingDelete(false)} className="rounded-md px-3 py-1.5 text-xs font-semibold">Keep it</button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmingDelete(true)} className="w-full rounded-lg border border-[var(--stroke)] px-4 py-2 text-sm font-semibold text-[var(--gray-text)] hover:border-red-300 hover:text-red-700">
                  Delete card
                </button>
              )}
            </div>
          )}
        </aside>
      </div>
    </Modal>
  );
};
