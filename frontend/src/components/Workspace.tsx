"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { KanbanBoard } from "@/components/KanbanBoard";
import { MembersPanel } from "@/components/MembersPanel";
import { Sidebar } from "@/components/Sidebar";
import type { Profile } from "@/lib/authApi";
import { boardDocumentToState, boardStateToUpdate, fetchBoard, saveBoard, type BoardDocument, type SaveSource } from "@/lib/boardApi";
import type { BoardData } from "@/lib/kanban";
import {
  createBoard,
  createOrganization,
  fetchBoards,
  fetchMembers,
  fetchOrganizations,
  type BoardSummary,
  type Member,
  type Organization,
} from "@/lib/workspaceApi";

type Props = { profile: Profile; onLogout: () => void };

// The open board is kept in the URL (?board=<id>), so a reload or a shared link opens it again.
const boardInUrl = () => new URLSearchParams(window.location.search).get("board");
const showBoardInUrl = (boardId: string | null) =>
  window.history.replaceState(null, "", boardId ? `?board=${encodeURIComponent(boardId)}` : window.location.pathname);

export const Workspace = ({ profile, onLogout }: Props) => {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [board, setBoard] = useState<BoardDocument | null>(null);
  // Bumped on every load so the board view remounts with the loaded state.
  const [loadCount, setLoadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [membersOpen, setMembersOpen] = useState(false);
  // Version of the last board state the server confirmed; queued saves each build on it.
  const boardVersion = useRef(0);

  const openBoard = useCallback(async (boardId: string) => {
    setLoading(true);
    setError("");
    try {
      const document = await fetchBoard(boardId);
      const [organizationBoards, organizationMembers] = await Promise.all([
        fetchBoards(document.organizationId),
        fetchMembers(document.organizationId),
      ]);
      boardVersion.current = document.version;
      setOrganizationId(document.organizationId);
      setBoards(organizationBoards);
      setMembers(organizationMembers);
      setBoard(document);
      setLoadCount((count) => count + 1);
      showBoardInUrl(boardId);
    } finally {
      setLoading(false);
    }
  }, []);

  const openOrganization = useCallback(async (id: string) => {
    const organizationBoards = await fetchBoards(id);
    if (organizationBoards.length) return openBoard(organizationBoards[0].id);
    setOrganizationId(id);
    setBoards([]);
    setMembers(await fetchMembers(id));
    setBoard(null);
    showBoardInUrl(null);
  }, [openBoard]);

  // Opens the board in the URL if this account can see it, else the first organization's first board.
  const startWorkspace = useCallback(async (loaded: Organization[]) => {
    setOrganizations(loaded);
    const requested = boardInUrl();
    if (requested) {
      try {
        return await openBoard(requested);
      } catch {
        // The board is gone or not shared with this account; open the first one instead.
      }
    }
    if (loaded.length) await openOrganization(loaded[0].id);
  }, [openBoard, openOrganization]);

  const loadWorkspace = useCallback(
    () => fetchOrganizations().then(startWorkspace).catch(() => {
      setError("Unable to load your workspace. Check the server and retry.");
    }).finally(() => setLoading(false)),
    [startWorkspace],
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const select = (action: Promise<void>) => {
    action.catch(() => setError("Unable to open that board. Check the server and retry."));
  };

  const handleCreateOrganization = async (name: string) => {
    const created = await createOrganization(name);
    setOrganizations(await fetchOrganizations());
    await openOrganization(created.id);
  };

  const handleCreateBoard = async (name: string) => {
    const created = await createBoard(organizationId, name);
    await openBoard(created.id);
  };

  const handleMembersClosed = () => {
    setMembersOpen(false);
    fetchMembers(organizationId).then(setMembers).catch(() => undefined);
  };

  const retry = () => {
    setLoading(true);
    setError("");
    void loadWorkspace();
  };

  const handleLeft = () => {
    setMembersOpen(false);
    showBoardInUrl(null);
    void loadWorkspace();
  };

  const handleSaveBoard = async (state: BoardData, source: SaveSource): Promise<BoardData> => {
    if (!board) throw new Error("Board is not loaded");
    const saved = await saveBoard(board.id, boardStateToUpdate(boardVersion.current, state), source);
    boardVersion.current = saved.version;
    return boardDocumentToState(saved);
  };

  const organization = organizations.find((item) => item.id === organizationId);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {organization && (
        <Sidebar
          profile={profile}
          organizations={organizations}
          organizationId={organizationId}
          boards={boards}
          boardId={board?.id ?? null}
          onSelectOrganization={(id) => select(openOrganization(id))}
          onSelectBoard={(id) => select(openBoard(id))}
          onCreateOrganization={handleCreateOrganization}
          onCreateBoard={handleCreateBoard}
          onShowMembers={() => setMembersOpen(true)}
          onLogout={onLogout}
        />
      )}
      <div className="min-w-0 flex-1">
        {error ? (
          <main className="flex min-h-screen flex-col items-center justify-center gap-4">
            <p role="alert">{error}</p>
            <button type="button" onClick={retry} className="rounded-lg border px-4 py-2 font-semibold">Retry</button>
          </main>
        ) : loading && !board ? (
          <main className="flex min-h-screen items-center justify-center text-sm text-[var(--gray-text)]" role="status">Loading board…</main>
        ) : board && organization ? (
          <KanbanBoard
            key={`${board.id}-${loadCount}`}
            boardId={board.id}
            boardName={board.name}
            organizationName={organization.name}
            role={board.role}
            members={members}
            currentUserId={profile.userId}
            initialBoard={boardDocumentToState(board)}
            onSaveBoard={handleSaveBoard}
            onReload={() => select(openBoard(board.id))}
          />
        ) : (
          <main className="flex min-h-screen items-center justify-center text-sm text-[var(--gray-text)]">
            This organization has no boards yet.
          </main>
        )}
      </div>
      {membersOpen && organization && (
        <MembersPanel organization={organization} currentUserId={profile.userId} onClose={handleMembersClosed} onLeft={handleLeft} />
      )}
    </div>
  );
};
