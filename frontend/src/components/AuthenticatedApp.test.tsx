import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthenticatedApp } from "@/components/AuthenticatedApp";
import type { Profile } from "@/lib/authApi";
import type { BoardDocument } from "@/lib/boardApi";

const response = (ok: boolean, status = ok ? 200 : 401) => ({ ok, status }) as Response;
const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
const boardDocument = { user: { id: "user", username: "user" }, board: { id: "board-user", userId: "user", version: 0, columns: [{ id: "backlog", title: "Backlog", position: 0 }], cards: [] } } satisfies BoardDocument;

type Backend = { session?: boolean; login?: Response; google?: boolean; profile?: Profile; onPut?: (url: string, init: RequestInit) => Response };
const passwordProfile: Profile = { userId: "user", username: "user", name: "user", email: null, avatarUrl: null };

// Answers each endpoint by URL, so the order of requests does not matter.
const stubBackend = ({ session = false, login = response(false), google = false, profile = passwordProfile, onPut }: Backend) => {
  let signedIn = session;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/auth/providers") return json({ google });
    if (url === "/api/me") return signedIn ? json(profile) : response(false);
    if (url === "/api/login") {
      signedIn = login.ok;
      return login;
    }
    if (url === "/api/logout") {
      signedIn = false;
      return response(true);
    }
    if (init?.method === "PUT" && onPut) return onPut(url, init);
    return json(boardDocument);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const signIn = async (password = "password") => {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Username"), "user");
  await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  return user;
};

describe("AuthenticatedApp", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it("shows sign-in when the backend has no session", async () => {
    stubBackend({});
    render(<AuthenticatedApp />);

    expect(await screen.findByRole("heading", { name: "Sign in to Kanban Studio" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Kanban Studio" })).not.toBeInTheDocument();
  });

  it("shows an error for invalid credentials", async () => {
    stubBackend({});
    render(<AuthenticatedApp />);
    await signIn("wrong");

    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect username or password.");
    expect(screen.queryByRole("heading", { name: "Kanban Studio" })).not.toBeInTheDocument();
  });

  it("explains when sign-in is throttled", async () => {
    stubBackend({ login: response(false, 429) });
    render(<AuthenticatedApp />);
    await signIn();

    expect(await screen.findByRole("alert")).toHaveTextContent("Too many failed sign-in attempts");
  });

  it("offers Google sign-in only when the backend enables it", async () => {
    stubBackend({ google: true });
    const { unmount } = render(<AuthenticatedApp />);
    expect(await screen.findByRole("link", { name: "Sign in with Google" })).toHaveAttribute("href", "/api/auth/google/login");
    unmount();

    stubBackend({ google: false });
    render(<AuthenticatedApp />);
    await screen.findByRole("heading", { name: "Sign in to Kanban Studio" });
    await expect.poll(() => screen.queryByRole("link", { name: "Sign in with Google" })).toBeNull();
  });

  it("shows a Google sign-in error from the callback and removes it from the URL", async () => {
    window.history.replaceState(null, "", "/?login_error=not_allowed");
    stubBackend({ google: true });
    render(<AuthenticatedApp />);

    expect(await screen.findByRole("alert")).toHaveTextContent("This Google account is not allowed to sign in.");
    expect(window.location.search).toBe("");
  });

  it("sends each queued save with the version returned by the previous save", async () => {
    const savedVersions: number[] = [];
    stubBackend({
      session: true,
      onPut: (url, init) => {
        expect(url).toBe("/api/board");
        const document = JSON.parse(init.body as string) as BoardDocument;
        savedVersions.push(document.board.version);
        return json({ ...document, board: { ...document.board, version: document.board.version + 1 } });
      },
    });
    const user = userEvent.setup();

    render(<AuthenticatedApp />);
    await user.type(await screen.findByLabelText("Column title"), "a{Enter}");
    await user.type(screen.getByLabelText("Column title"), "b{Enter}");

    await expect.poll(() => savedVersions).toEqual([0, 1]);
    expect(await screen.findByTestId("save-status")).toHaveTextContent("Saved");
  });

  it("shows the Google name, email, and photo of the signed-in user", async () => {
    stubBackend({ session: true, profile: { userId: "g1", username: "ada@example.com", name: "Ada Lovelace", email: "ada@example.com", avatarUrl: "https://lh3.googleusercontent.com/a/ada" } });
    render(<AuthenticatedApp />);

    const badge = await screen.findByRole("group", { name: "Signed-in user" });
    expect(badge).toHaveTextContent("Ada Lovelace");
    expect(badge).toHaveTextContent("ada@example.com");
    expect(badge.querySelector("img")).toHaveAttribute("src", "https://lh3.googleusercontent.com/a/ada");
  });

  it("shows the board after login and returns to sign-in after logout", async () => {
    stubBackend({ login: response(true) });
    render(<AuthenticatedApp />);
    const user = await signIn();
    expect(await screen.findByRole("heading", { name: "Kanban Studio" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Signed-in user" })).toHaveTextContent("user");

    await user.click(screen.getByRole("button", { name: "Log out" }));
    expect(await screen.findByRole("heading", { name: "Sign in to Kanban Studio" })).toBeInTheDocument();
  });
});
