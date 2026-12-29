import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import clsx from "clsx";
import { CardFace } from "@/components/KanbanCardPreview";
import type { Card } from "@/lib/kanban";
import type { Member } from "@/lib/workspaceApi";

type KanbanCardProps = {
  card: Card;
  assignee?: Member;
  readOnly: boolean;
  onOpen: (cardId: string) => void;
};

export const KanbanCard = ({ card, assignee, readOnly, onOpen }: KanbanCardProps) => {
  // Only the pointer listeners: the drag attributes would make the whole card a button around the
  // Open button, and dragging is pointer-only (the board has no keyboard sensor).
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: card.id, disabled: readOnly });

  return (
    <article
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={clsx(
        "group relative rounded-2xl border border-[var(--stroke)] bg-white p-4 shadow-[0_4px_14px_rgba(3,33,71,0.06)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[var(--primary-blue)]/40 hover:shadow-[0_12px_24px_rgba(3,33,71,0.10)]",
        isDragging && "opacity-60 shadow-[0_18px_32px_rgba(3,33,71,0.16)]",
      )}
      {...listeners}
      data-testid={`card-${card.id}`}
    >
      <CardFace
        card={card}
        assignee={assignee}
        title={
          // The drag sensor needs a 6px movement, so a click opens the card instead of dragging it.
          <button type="button" onClick={() => onOpen(card.id)} aria-label={`Open ${card.title}`} className="text-left after:absolute after:inset-0 hover:text-[var(--primary-blue)] focus:outline-none focus-visible:underline">
            {card.title}
          </button>
        }
      />
    </article>
  );
};
