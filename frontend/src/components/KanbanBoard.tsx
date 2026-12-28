"use client";

import { useState } from "react";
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
  renameColumn,
  updateCard,
  type BoardData,
} from "@/lib/kanban";
import { useSavedBoard, type SaveBoard } from "@/lib/useSavedBoard";
import type { Profile } from "@/lib/authApi";

type Props = {
  initialBoard: BoardData;
  profile?: Profile;
  onSaveBoard: SaveBoard;
  onLogout?: () => void;
  onReload?: () => void;
};

export const KanbanBoard = ({ initialBoard, profile, onSaveBoard, onLogout, onReload }: Props) => {
  const { board, saving, saveError, conflict, commit, retrySave } = useSavedBoard(initialBoard, onSaveBoard);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

  // Failed saves surface through saveError; the rejected promise is only for callers that await it.
  const save = (update: (current: BoardData) => BoardData) => {
    void commit(update).catch(() => undefined);
  };

  const handleConfirmProposal = async (operations: AiOperation[]) => {
    await commit((current) => applyProposal(current, operations), "ai");
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveCardId(event.active.id as string);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveCardId(null);
    if (!over || active.id === over.id) return;
    save((prev) => ({ ...prev, columns: moveCard(prev.columns, active.id as string, over.id as string) }));
  };

  const handleAddCard = (columnId: string, title: string, details: string) => {
    const card = { id: createId("card"), title, details: details || "No details yet." };
    save((prev) => addCard(prev, columnId, card));
  };

  const handleAddColumn = (title: string) => {
    const column = { id: createId("column"), title, cardIds: [] };
    save((prev) => addColumn(prev, column));
  };

  const activeCard = activeCardId ? board.cards[activeCardId] : null;

  return (
    <div className="relative overflow-hidden">
      <div className="pointer-events-none absolute left-0 top-0 h-[420px] w-[420px] -translate-x-1/3 -translate-y-1/3 rounded-full bg-[radial-gradient(circle,_rgba(32,157,215,0.25)_0%,_rgba(32,157,215,0.05)_55%,_transparent_70%)]" />
      <div className="pointer-events-none absolute bottom-0 right-0 h-[520px] w-[520px] translate-x-1/4 translate-y-1/4 rounded-full bg-[radial-gradient(circle,_rgba(117,57,145,0.18)_0%,_rgba(117,57,145,0.05)_55%,_transparent_75%)]" />

      <main className="relative mx-auto flex min-h-screen max-w-[1500px] flex-col gap-10 px-6 pb-16 pt-12">
        <BoardHeader
          columns={board.columns}
          profile={profile}
          saving={saving}
          saveError={saveError}
          conflict={conflict}
          aiOpen={aiOpen}
          activityOpen={activityOpen}
          onRetrySave={retrySave}
          onReload={onReload}
          onAddColumn={handleAddColumn}
          onToggleAi={() => setAiOpen((open) => !open)}
          onToggleActivity={() => setActivityOpen((open) => !open)}
          onLogout={onLogout}
        />

        <ActivityPanel open={activityOpen} saving={saving} />

        <AiChatSidebar open={aiOpen} board={board} onClose={() => setAiOpen(false)} onConfirm={handleConfirmProposal} />

        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <section className="grid gap-6 lg:grid-cols-5">
            {board.columns.map((column) => (
              <KanbanColumn
                key={column.id}
                column={column}
                cards={column.cardIds.map((cardId) => board.cards[cardId])}
                onRename={(columnId, title) => save((prev) => renameColumn(prev, columnId, title))}
                onAddCard={handleAddCard}
                onDeleteCard={(cardId) => save((prev) => deleteCard(prev, cardId))}
                onUpdateCard={(cardId, title, details) => save((prev) => updateCard(prev, cardId, { title, details }))}
                onDeleteColumn={(columnId) => save((prev) => deleteColumn(prev, columnId))}
              />
            ))}
          </section>
          <DragOverlay>
            {activeCard ? (
              <div className="w-[260px]">
                <KanbanCardPreview card={activeCard} />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </main>
    </div>
  );
};
