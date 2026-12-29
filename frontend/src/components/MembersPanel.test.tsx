import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MembersPanel } from "@/components/MembersPanel";
import type { Member } from "@/lib/workspaceApi";

const member = (userId: string, name: string, role: Member["role"]): Member =>
  ({ userId, username: userId, name, email: `${userId}@example.com`, avatarUrl: null, role });

const stubMembers = (initial: Member[], failure?: { status: number; detail: string }) => {
  let members = initial;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (failure && init?.method) return { ok: false, status: failure.status, json: async () => ({ detail: failure.detail }) };
    if (init?.method === "POST") {
      const { identifier, role } = JSON.parse(init.body as string) as { identifier: string; role: Member["role"] };
      members = [...members, member(identifier, identifier, role)];
      return { ok: true, status: 201, json: async () => members.at(-1) };
    }
    if (init?.method === "PATCH") {
      const { role } = JSON.parse(init.body as string) as { role: Member["role"] };
      members = members.map((item) => (url.endsWith(`/${item.userId}`) ? { ...item, role } : item));
      return { ok: true, status: 204, json: async () => undefined };
    }
    if (init?.method === "DELETE") {
      members = members.filter((item) => !url.endsWith(`/${item.userId}`));
      return { ok: true, status: 204, json: async () => undefined };
    }
    return { ok: true, status: 200, json: async () => ({ members }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("MembersPanel", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lets an admin add members and change roles", async () => {
    const fetchMock = stubMembers([member("user", "user", "admin"), member("mia", "Mia", "member")]);
    render(<MembersPanel organization={{ id: "org-1", name: "Acme", role: "admin" }} currentUserId="user" onClose={vi.fn()} onLeft={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Members of Acme" });
    expect(await within(dialog).findByText("Mia")).toBeInTheDocument();
    expect(within(dialog).getByText("user (you)")).toBeInTheDocument();

    await userEvent.selectOptions(within(dialog).getByLabelText("Role of Mia"), "viewer");
    expect(fetchMock).toHaveBeenCalledWith("/api/orgs/org-1/members/mia", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ role: "viewer" }) }));
    expect(await within(dialog).findByDisplayValue("viewer")).toBeInTheDocument();

    await userEvent.type(within(dialog).getByLabelText("Add by username or email"), "sam");
    await userEvent.selectOptions(within(dialog).getByLabelText("New member role"), "viewer");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add member" }));
    expect(await within(dialog).findByText("sam")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Add by username or email")).toHaveValue("");
  });

  it("shows the server's reason when a change is refused", async () => {
    stubMembers([member("user", "user", "admin")], { status: 404, detail: "No user with that username or email. They need to sign up first." });
    render(<MembersPanel organization={{ id: "org-1", name: "Acme", role: "admin" }} currentUserId="user" onClose={vi.fn()} onLeft={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Add by username or email"), "ghost");
    await userEvent.click(screen.getByRole("button", { name: "Add member" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("They need to sign up first.");
  });

  it("only lets non-admins see roles and leave", async () => {
    stubMembers([member("user", "user", "admin"), member("mia", "Mia", "member")]);
    const onLeft = vi.fn();
    render(<MembersPanel organization={{ id: "org-1", name: "Acme", role: "member" }} currentUserId="mia" onClose={vi.fn()} onLeft={onLeft} />);
    expect(await screen.findByText("Mia (you)")).toBeInTheDocument();
    expect(screen.queryByLabelText("Add by username or email")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Role of user")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Leave" }));
    await expect.poll(() => onLeft.mock.calls.length).toBe(1);
  });
});
