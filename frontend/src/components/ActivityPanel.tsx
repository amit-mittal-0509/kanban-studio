import { useEffect, useState } from "react";
import { describeEvent, fetchEvents, type BoardEvent } from "@/lib/activityApi";

type Props = { boardId: string; open: boolean; saving: boolean };

// Recent board changes, newest first. Reloads when opened and after each save finishes.
export const ActivityPanel = ({ boardId, open, saving }: Props) => {
  const [events, setEvents] = useState<BoardEvent[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open || saving) return;
    let active = true;
    fetchEvents(boardId).then((loaded) => {
      if (!active) return;
      setEvents(loaded);
      setError(false);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
    };
  }, [boardId, open, saving]);

  if (!open) return null;
  return (
    <section id="activity-panel" aria-label="Activity" className="rounded-3xl border border-[var(--stroke)] bg-white/80 p-6 shadow-[var(--shadow)]">
      <h2 className="font-display text-lg font-semibold text-[var(--navy-dark)]">Activity</h2>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">Could not load activity.</p>}
      {events && !events.length && <p className="mt-3 text-sm text-[var(--gray-text)]">No changes yet.</p>}
      {events && events.length > 0 && (
        <ol className="mt-3 flex max-h-72 flex-col gap-2 overflow-y-auto text-sm">
          {events.map((event) => (
            <li key={event.id} className="flex flex-wrap items-baseline gap-2">
              <time dateTime={event.createdAt} className="text-xs text-[var(--gray-text)]">{new Date(event.createdAt).toLocaleString()}</time>
              {event.source === "ai" && <span className="rounded-full bg-[var(--secondary-purple)] px-2 text-xs font-semibold text-white">AI</span>}
              <span className="text-[var(--navy-dark)]"><span className="font-semibold">{event.actorName}</span> {describeEvent(event)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
