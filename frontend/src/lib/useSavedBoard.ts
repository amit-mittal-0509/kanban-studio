import { useRef, useState } from "react";
import { BoardConflictError, type SaveSource } from "@/lib/boardApi";
import type { BoardData } from "@/lib/kanban";

export type SaveBoard = (board: BoardData, source: SaveSource) => Promise<BoardData>;

// Applies board updates optimistically and saves them in order. A save result only
// replaces local state if no newer local change happened while it was in flight.
export const useSavedBoard = (initialBoard: BoardData, onSaveBoard: SaveBoard) => {
  const [board, setBoard] = useState<BoardData>(initialBoard);
  const boardRef = useRef(board);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  // A retry resends the failed changes, so it keeps their label.
  const failedSource = useRef<SaveSource>("user");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [conflict, setConflict] = useState(false);

  const enqueueSave = (snapshot: BoardData, source: SaveSource): Promise<BoardData> => {
    setSaving(true);
    setSaveError(false);
    const pending = saveQueue.current.catch(() => undefined).then(() => onSaveBoard(snapshot, source));
    saveQueue.current = pending.catch(() => undefined);
    pending.then((saved) => {
      if (boardRef.current === snapshot) {
        boardRef.current = saved;
        setBoard(saved);
        setSaving(false);
        setSaveError(false);
      }
    }).catch((error: unknown) => {
      failedSource.current = source;
      setConflict(error instanceof BoardConflictError);
      setSaveError(true);
      setSaving(false);
    });
    return pending;
  };

  const commit = (update: (current: BoardData) => BoardData, source: SaveSource = "user"): Promise<BoardData> => {
    const next = update(boardRef.current);
    if (next === boardRef.current) return Promise.resolve(next);
    boardRef.current = next;
    setBoard(next);
    return enqueueSave(next, source);
  };

  const retrySave = () => {
    void enqueueSave(boardRef.current, failedSource.current).catch(() => undefined);
  };

  return { board, saving, saveError, conflict, commit, retrySave };
};
