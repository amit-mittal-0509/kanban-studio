"use client";

import { useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  closestCorners,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { BoardHeader } from "@/components/BoardHeader";
import { CardDetailModal, type CardChanges } from "@/components/CardDetailModal";
import { KanbanColumn } from "@/components/KanbanColumn";
import { KanbanCardPreview } from "@/components/KanbanCardPreview";
import { ActivityPanel } from "@/components/ActivityPanel";
import { AiChatSidebar } from "@/components/AiChatSidebar";
import { applyProposal, type AiOperation } from "@/lib/aiApi";
import {
  addCard,
  addColumn,
  createId,
  deleteCard,
  deleteColumn,
  moveCard,
  moveCardToColumn,
  newCard,
  renameColumn,
  updateCard,
  type BoardData,
} from "@/lib/kanban";
import { useSavedBoard, type SaveBoard } from "@/lib/useSavedBoard";
import { canEdit, isAdmin, type Member, type Role } from "@/lib/workspaceApi";

type Props = {
  boardId: string;
  boardName: string;
  organizationName: string;
  role: Role;
  members: Member[];
  currentUserId: string;
  initialBoard: BoardData;
  onSaveBoard: SaveBoard;
  onReload?: () => void;
};

export const KanbanBoard = ({
  boardId, boardName, organizationName, role, members, currentUserId, initialBoard, onSaveBoard, onReload,
}: Props) => {
  const { board, saving, saveError, conflict, commit, retrySave } = useSavedBoard(initialBoard, onSaveBoard);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const readOnly = !canEdit(role);
  const membersById = useMemo(() => new Map(members.map((member) => [member.userId, member])), [members]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  // Failed saves surface through saveError; the rejected promise is only for callers that await it.
  const save = (update: (current: BoardData) => BoardData) => {
    void commit(update).catch(() => undefined);
  };

  const handleConfirmProposal = async (operations: AiOperation[]) => {
    await commit((current) => applyProposal(current, operations), "ai");
  };

  const handleDragStart = (event: DragStartEvent) => setActiveCardId(event.active.id as string);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveCardId(null);
    if (!over || active.id === over.id) return;
    save((prev) => ({ ...prev, columns: moveCard(prev.columns, active.id as string, over.id as string) }));
  };

  const handleSaveCard = (cardId: string, changes: CardChanges, columnId: string) =>
    save((prev) => moveCardToColumn(updateCard(prev, cardId, changes), cardId, columnId));

  const activeCard = activeCardId ? board.cards[activeCardId] : null;
  const openCard = openCardId ? board.cards[openCardId] : undefined;
  const openCardColumn = board.columns.find((column) => openCardId && column.cardIds.includes(openCardId));

  return (
    <main className="flex min-h-screen min-w-0 flex-col gap-6 px-4 pb-12 pt-6 sm:px-8">
      <BoardHeader
        boardName={boardName}
        organizationName={organizationName}
        role={role}
        columns={board.columns}
        cardCount={Object.keys(board.cards).length}
        readOnly={readOnly}
        saving={saving}
        saveError={saveError}
        conflict={conflict}
        aiOpen={aiOpen}
        activityOpen={activityOpen}
        onRetrySave={retrySave}
        onReload={onReload}
        onAddColumn={(title) => save((prev) => addColumn(prev, { id: createId("column"), title, cardIds: [] }))}
        onToggleAi={() => setAiOpen((open) => !open)}
        onToggleActivity={() => setActivityOpen((open) => !open)}
      />

      <ActivityPanel boardId={boardId} open={activityOpen} saving={saving} />

      {!readOnly && <AiChatSidebar open={aiOpen} boardId={boardId} board={board} onClose={() => setAiOpen(false)} onConfirm={handleConfirmProposal} />}

      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <section aria-label="Board columns" className="flex items-start gap-4 overflow-x-auto pb-4">
          {board.columns.map((column) => (
            <KanbanColumn
              key={column.id}
              column={column}
              cards={column.cardIds.map((cardId) => board.cards[cardId])}
              members={membersById}
              readOnly={readOnly}
              onRename={(columnId, title) => save((prev) => renameColumn(prev, columnId, title))}
              onAddCard={(columnId, title, details) => save((prev) => addCard(prev, columnId, newCard(title, details)))}
              onOpenCard={setOpenCardId}
              onDeleteColumn={(columnId) => save((prev) => deleteColumn(prev, columnId))}
            />
          ))}
        </section>
        <DragOverlay>
          {activeCard ? (
            <div className="w-[276px]">
              <KanbanCardPreview card={activeCard} assignee={activeCard.assigneeId ? membersById.get(activeCard.assigneeId) : undefined} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {openCard && openCardColumn && (
        <CardDetailModal
          boardId={boardId}
          card={openCard}
          columnId={openCardColumn.id}
          columns={board.columns}
          members={members}
          readOnly={readOnly}
          currentUserId={currentUserId}
          canModerate={isAdmin(role)}
          onSave={(changes, columnId) => handleSaveCard(openCard.id, changes, columnId)}
          onDelete={() => save((prev) => deleteCard(prev, openCard.id))}
          onClose={() => setOpenCardId(null)}
        />
      )}
    </main>
  );
};
