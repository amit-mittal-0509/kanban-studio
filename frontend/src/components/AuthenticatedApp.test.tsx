import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthenticatedApp } from "@/components/AuthenticatedApp";
import type { Profile } from "@/lib/authApi";
import type { BoardDocument, BoardUpdate } from "@/lib/boardApi";

const reply = (status: number, body?: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

const columns = [{ id: "backlog", title: "Backlog", position: 0 }];
const board = (id: string, name: string, version = 0): BoardDocument => ({ id, organizationId: "org-user", name, version, role: "admin", columns, cards: [] });
const passwordProfile: Profile = { userId: "user", username: "user", name: "user", email: null, avatarUrl: null };

type Backend = {
  session?: boolean;
  login?: number;
  signup?: number;
  google?: boolean;
  profile?: Profile;
  onPut?: (url: string, update: BoardUpdate) => Response;
};

// Answers each endpoint by URL, so the order of requests does not matter.
const stubBackend = ({ session = false, login = 401, signup = 201, google = false, profile = passwordProfile, onPut }: Backend) => {
  let signedIn = session;
  const boards = [board("board-user", "My board"), board("board-2", "Roadmap")];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/auth/providers") return reply(200, { google });
    if (url === "/api/me") return signedIn ? reply(200, profile) : reply(401);
    if (url === "/api/login") {
      signedIn = login === 200;
      return reply(login, login === 429 ? { detail: "Too many" } : {});
    }
    if (url === "/api/signup") {
      signedIn = signup === 201;
      return reply(signup, signup === 409 ? { detail: "That username is taken." } : profile);
    }
    if (url === "/api/logout") {
      signedIn = false;
      return reply(200, {});
    }
    if (url === "/api/orgs") return reply(200, { organizations: [{ id: "org-user", name: "user's workspace", role: "admin" }] });
    if (url === "/api/orgs/org-user/boards") return reply(200, { boards: boards.map(({ id, name }) => ({ id, name })) });
    if (url === "/api/orgs/org-user/members") return reply(200, { members: [{ ...profile, role: "admin" }] });
    if (init?.method === "PUT" && onPut) return onPut(url, JSON.parse(init.body as string) as BoardUpdate);
    const found = boards.find((item) => url === `/api/boards/${item.id}`);
    return found ? reply(200, found) : reply(404, { detail: "Board not found" });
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
    expect(screen.queryByRole("navigation", { name: "Boards" })).not.toBeInTheDocument();
  });

  it("shows an error for invalid credentials", async () => {
    stubBackend({});
    render(<AuthenticatedApp />);
    await signIn("wrong");

    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect username or password.");
  });

  it("explains when sign-in is throttled", async () => {
    stubBackend({ login: 429 });
    render(<AuthenticatedApp />);
    await signIn();

    expect(await screen.findByRole("alert")).toHaveTextContent("Too many failed sign-in attempts");
  });

  it("creates an account and opens its workspace", async () => {
    const fetchMock = stubBackend({ profile: { ...passwordProfile, userId: "ada", username: "ada", name: "Ada" } });
    const user = userEvent.setup();
    render(<AuthenticatedApp />);
    await user.click(await screen.findByRole("button", { name: "Create an account" }));
    await user.type(screen.getByLabelText("Your name"), "Ada");
    await user.type(screen.getByLabelText(/^Username/), "ada");
    await user.type(screen.getByLabelText(/^Password/), "password123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("heading", { level: 1, name: "My board" })).toBeInTheDocument();
    const signup = fetchMock.mock.calls.find(([url]) => url === "/api/signup");
    expect(JSON.parse(signup?.[1]?.body as string)).toEqual({ username: "ada", password: "password123", name: "Ada" });
  });

  it("shows why an account could not be created", async () => {
    stubBackend({ signup: 409 });
    const user = userEvent.setup();
    render(<AuthenticatedApp />);
    await user.click(await screen.findByRole("button", { name: "Create an account" }));
    await user.type(screen.getByLabelText(/^Username/), "user");
    await user.type(screen.getByLabelText(/^Password/), "password123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("That username is taken.");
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

  it("switches boards and remembers the open board in the URL", async () => {
    stubBackend({ session: true });
    const user = userEvent.setup();
    render(<AuthenticatedApp />);
    expect(await screen.findByRole("heading", { level: 1, name: "My board" })).toBeInTheDocument();
    expect(window.location.search).toBe("?board=board-user");

    await user.click(within(screen.getByRole("navigation", { name: "Boards" })).getByRole("button", { name: "Roadmap" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Roadmap" })).toBeInTheDocument();
    expect(window.location.search).toBe("?board=board-2");
    expect(screen.getByRole("button", { name: "Roadmap" })).toHaveAttribute("aria-current", "page");
  });

  it("opens the board from the URL, or the first board when it is not available", async () => {
    window.history.replaceState(null, "", "/?board=board-2");
    stubBackend({ session: true });
    const { unmount } = render(<AuthenticatedApp />);
    expect(await screen.findByRole("heading", { level: 1, name: "Roadmap" })).toBeInTheDocument();
    unmount();

    window.history.replaceState(null, "", "/?board=someone-elses");
    stubBackend({ session: true });
    render(<AuthenticatedApp />);
    expect(await screen.findByRole("heading", { level: 1, name: "My board" })).toBeInTheDocument();
  });

  it("sends each queued save with the version returned by the previous save", async () => {
    const savedVersions: number[] = [];
    stubBackend({
      session: true,
      onPut: (url, update) => {
        expect(url).toBe("/api/boards/board-user");
        savedVersions.push(update.version);
        return reply(200, { ...board("board-user", "My board", update.version + 1), columns: update.columns, cards: update.cards });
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

  it("shows the workspace after login and returns to sign-in after logout", async () => {
    stubBackend({ login: 200 });
    render(<AuthenticatedApp />);
    const user = await signIn();
    expect(await screen.findByRole("heading", { level: 1, name: "My board" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Signed-in user" })).toHaveTextContent("user");

    await user.click(screen.getByRole("button", { name: "Log out" }));
    expect(await screen.findByRole("heading", { name: "Sign in to Kanban Studio" })).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });
});
