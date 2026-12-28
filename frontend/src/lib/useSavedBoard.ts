import { useRef, useState } from "react";
import { BoardConflictError } from "@/lib/boardApi";
import type { BoardData } from "@/lib/kanban";

// Applies board updates optimistically and saves them in order. A save result only
// replaces local state if no newer local change happened while it was in flight.
export const useSavedBoard = (initialBoard: BoardData, onSaveBoard: (board: BoardData) => Promise<BoardData>) => {
  const [board, setBoard] = useState<BoardData>(initialBoard);
  const boardRef = useRef(board);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [conflict, setConflict] = useState(false);

  const enqueueSave = (snapshot: BoardData): Promise<BoardData> => {
    setSaving(true);
    setSaveError(false);
    const pending = saveQueue.current.catch(() => undefined).then(() => onSaveBoard(snapshot));
    saveQueue.current = pending.catch(() => undefined);
    pending.then((saved) => {
      if (boardRef.current === snapshot) {
        boardRef.current = saved;
        setBoard(saved);
        setSaving(false);
        setSaveError(false);
      }
    }).catch((error: unknown) => {
      setConflict(error instanceof BoardConflictError);
      setSaveError(true);
      setSaving(false);
    });
    return pending;
  };

  const commit = (update: (current: BoardData) => BoardData): Promise<BoardData> => {
    const next = update(boardRef.current);
    if (next === boardRef.current) return Promise.resolve(next);
    boardRef.current = next;
    setBoard(next);
    return enqueueSave(next);
  };

  const retrySave = () => {
    void enqueueSave(boardRef.current).catch(() => undefined);
  };

  return { board, saving, saveError, conflict, commit, retrySave };
};
