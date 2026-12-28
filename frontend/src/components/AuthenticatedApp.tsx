"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { KanbanBoard } from "@/components/KanbanBoard";
import { SignInForm } from "@/components/SignInForm";
import { fetchProfile, googleLoginMessage, logIn, logOut, type Profile } from "@/lib/authApi";
import { boardDocumentToState, boardStateToDocument, fetchBoard, saveBoard, type BoardDocument, type SaveSource } from "@/lib/boardApi";
import type { BoardData } from "@/lib/kanban";

type AuthState = "checking" | "signed-out" | "signed-in";

export const AuthenticatedApp = () => {
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [boardDocument, setBoardDocument] = useState<BoardDocument | null>(null);
  const [boardLoading, setBoardLoading] = useState(true);
  const [boardError, setBoardError] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  // Version of the last board state the server confirmed; queued saves each build on it.
  const boardVersion = useRef(0);

  const loadBoard = useCallback(async () => {
    setBoardLoading(true);
    setBoardError("");
    try {
      const [document, signedInProfile] = await Promise.all([fetchBoard(), fetchProfile()]);
      boardVersion.current = document.board.version;
      setBoardDocument(document);
      setProfile(signedInProfile);
    } catch {
      setBoardError("Unable to load your board. Check the server and retry.");
    } finally {
      setAuthState("signed-in");
      setBoardLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const loginError = new URLSearchParams(window.location.search).get("login_error");
    if (loginError) window.history.replaceState(null, "", window.location.pathname);
    // A Google sign-in error from the callback is shown on the sign-in form.
    const showSignIn = () => {
      if (loginError) setError(googleLoginMessage(loginError));
      setAuthState("signed-out");
    };
    fetchProfile().then(async (signedInProfile) => {
      if (!active) return;
      if (signedInProfile) await loadBoard();
      else showSignIn();
    }).catch(() => {
      if (active) showSignIn();
    });
    return () => {
      active = false;
    };
  }, [loadBoard]);

  const handleSaveBoard = async (state: BoardData, source: SaveSource): Promise<BoardData> => {
    if (!boardDocument) throw new Error("Board is not loaded");
    const board = { id: boardDocument.board.id, version: boardVersion.current };
    const saved = await saveBoard(boardStateToDocument(boardDocument.user, board, state), source);
    boardVersion.current = saved.board.version;
    return boardDocumentToState(saved);
  };

  const handleLogin = async (username: string, password: string) => {
    setError("");
    setIsSubmitting(true);
    try {
      const result = await logIn(username, password);
      if (result === "ok") await loadBoard();
      else if (result === "throttled") setError("Too many failed sign-in attempts. Try again in a few minutes.");
      else setError("Incorrect username or password.");
    } catch {
      setError("Unable to sign in. Check the server and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setError("");
    try {
      if (await logOut()) {
        setBoardDocument(null);
        setProfile(null);
        setAuthState("signed-out");
      } else {
        setError("Unable to log out. Try again.");
      }
    } catch {
      setError("Unable to log out. Check the server and try again.");
    }
  };

  if (authState === "checking") {
    return (
      <main className="flex min-h-screen items-center justify-center text-sm text-[var(--gray-text)]" role="status">
        Checking sign-in…
      </main>
    );
  }

  if (authState === "signed-out") {
    return <SignInForm error={error} isSubmitting={isSubmitting} onSubmit={handleLogin} />;
  }

  if (boardLoading) return <main className="flex min-h-screen items-center justify-center" role="status">Loading board…</main>;
  if (!boardDocument) return <main className="flex min-h-screen flex-col items-center justify-center gap-4"><p role="alert">{boardError}</p><button type="button" onClick={loadBoard}>Retry</button></main>;
  return (
    <>
      {error && <p className="sr-only" role="alert">{error}</p>}
      <KanbanBoard initialBoard={boardDocumentToState(boardDocument)} profile={profile ?? undefined} onSaveBoard={handleSaveBoard} onLogout={handleLogout} onReload={loadBoard} />
    </>
  );
};
