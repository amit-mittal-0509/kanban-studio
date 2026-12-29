import clsx from "clsx";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { Card, Column } from "@/lib/kanban";
import type { Member } from "@/lib/workspaceApi";
import { KanbanCard } from "@/components/KanbanCard";
import { NewCardForm } from "@/components/NewCardForm";

type KanbanColumnProps = {
  column: Column;
  cards: Card[];
  members: Map<string, Member>;
  readOnly: boolean;
  onRename: (columnId: string, title: string) => void;
  onAddCard: (columnId: string, title: string, details: string) => void;
  onOpenCard: (cardId: string) => void;
  onDeleteColumn: (columnId: string) => void;
};

export const KanbanColumn = ({ column, cards, members, readOnly, onRename, onAddCard, onOpenCard, onDeleteColumn }: KanbanColumnProps) => {
  const { setNodeRef, isOver } = useDroppable({ id: column.id, disabled: readOnly });

  return (
    <section
      ref={setNodeRef}
      className={clsx(
        "flex min-h-[420px] w-[300px] shrink-0 flex-col rounded-3xl border border-[var(--stroke)] bg-[var(--surface-strong)] p-3 transition",
        isOver && "ring-2 ring-[var(--accent-yellow)]",
      )}
      data-testid={`column-${column.id}`}
    >
      <div className="flex items-center gap-2 px-1">
        {/* Saved on blur or Enter rather than per keystroke, so a rename is one save and one
            activity event. Keyed by title so a change from elsewhere (e.g. the AI) resets it. */}
        <input
          key={column.title}
          defaultValue={column.title}
          disabled={readOnly}
          onBlur={(event) => {
            const title = event.target.value.trim();
            if (title && title !== column.title) onRename(column.id, title);
            else event.target.value = column.title;
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.value = column.title;
            if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
          }}
          className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-1 font-display text-sm font-semibold uppercase tracking-[0.12em] text-[var(--navy-dark)] outline-none focus:bg-white focus:ring-2 focus:ring-[var(--primary-blue)]/30 disabled:cursor-default"
          aria-label="Column title"
        />
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-[var(--gray-text)]" aria-label={`${cards.length} cards`}>{cards.length}</span>
        {!readOnly && (
          <button
            type="button"
            disabled={cards.length > 0}
            title={cards.length ? "Move or delete cards before deleting this column" : "Delete column"}
            aria-label={`Delete ${column.title} column`}
            onClick={() => onDeleteColumn(column.id)}
            className="rounded-md px-1.5 py-0.5 text-sm text-[var(--gray-text)] hover:bg-white hover:text-red-700 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[var(--gray-text)]"
          >
            ×
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-1 flex-col gap-3">
        <SortableContext items={column.cardIds} strategy={verticalListSortingStrategy}>
          {cards.map((card) => (
            <KanbanCard
              key={card.id}
              card={card}
              assignee={card.assigneeId ? members.get(card.assigneeId) : undefined}
              readOnly={readOnly}
              onOpen={onOpenCard}
            />
          ))}
        </SortableContext>
        {cards.length === 0 && (
          <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-[var(--stroke)] px-3 py-6 text-center text-xs font-semibold uppercase tracking-[0.2em] text-[var(--gray-text)]">
            {readOnly ? "No cards" : "Drop a card here"}
          </div>
        )}
      </div>
      {!readOnly && <NewCardForm onAdd={(title, details) => onAddCard(column.id, title, details)} />}
    </section>
  );
};
