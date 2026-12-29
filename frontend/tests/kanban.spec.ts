import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import type { BoardDocument } from "../src/lib/boardApi";

const BOARD = "/api/boards/board-user";
const defaultColumns = ["Backlog", "Selected for Development", "In Progress", "Done"].map((title, position) => ({
  id: ["backlog", "selected-for-development", "in-progress", "done"][position], title, position,
}));
let api: APIRequestContext;
let original: BoardDocument;
let cspViolations: string[];
test.describe.configure({ mode: "serial" });

// Writes a whole board through the API, using the current version so the save is not rejected as stale.
const replaceBoard = async (columns: BoardDocument["columns"], cards: BoardDocument["cards"]) => {
  const { version } = await (await api.get(BOARD)).json() as BoardDocument;
  const response = await api.put(BOARD, { data: { version, columns, cards } });
  expect(response.ok()).toBe(true);
};

test.beforeEach(async ({ playwright, baseURL, page }) => {
  // Every flow must work under the server's Content-Security-Policy; Chromium reports blocked content as console errors.
  cspViolations = [];
  page.on("console", (message) => {
    if (message.type() === "error" && message.text().includes("Content Security Policy")) cspViolations.push(message.text());
  });
  api = await playwright.request.newContext({ baseURL: baseURL?.replace("localhost", "127.0.0.1") });
  await api.post("/api/login", { data: { username: "user", password: "password" } });
  original = await (await api.get(BOARD)).json() as BoardDocument;
  await replaceBoard(defaultColumns, []);
});

test.afterEach(async () => {
  await replaceBoard(original.columns, original.cards);
  await api.dispose();
  expect(cspViolations).toEqual([]);
});

const signIn = async (page: Page, username = "user", password = "password") => {
  await page.goto("/?board=board-user");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
};

const addCard = async (page: Page, title = "Playwright card") => {
  const column = page.getByTestId("column-backlog");
  await column.getByRole("button", { name: /add a card/i }).click();
  await column.getByPlaceholder("Card title").fill(title);
  await column.getByPlaceholder("Details").fill("Added via e2e.");
  await column.getByRole("button", { name: /add card/i }).click();
  await expect(column.getByText(title)).toBeVisible();
  await expect(page.getByTestId("save-status")).toHaveText("Saved");
};

const openAiWithProposal = async (page: Page, title = "AI card") => {
  await page.route("**/ai/chat", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      assistantText: "I can add that card.",
      proposal: {
        summary: `Add ${title}`,
        operations: [{ type: "create_card", id: `ai-${title.toLowerCase().replaceAll(" ", "-")}`, columnId: "backlog", title, details: "Proposed by AI." }],
      },
    }),
  }));
  await page.getByRole("button", { name: "AI assistant" }).click();
  await page.getByLabel("Message the AI assistant").fill(`Please add ${title}`);
  await page.getByLabel("Message the AI assistant").press("Enter");
  await expect(page.getByRole("region", { name: "AI proposed changes" })).toBeVisible();
};

// A new account in its own browser context. Usernames are unique per run.
const signUp = async (browser: Browser, name: string) => {
  const username = `${name.toLowerCase()}-${Date.now().toString(36)}`;
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel(/^Username/).fill(username);
  await page.getByLabel(/^Password/).fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My board" })).toBeVisible();
  return { page, username, close: () => context.close() };
};

test("requires sign-in and logs out", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in to Kanban Studio" })).toBeVisible();
  await page.getByLabel("Username").fill("user");
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Incorrect username or password.", { exact: true })).toBeVisible();
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(4);
  await expect(page.getByRole("group", { name: "Signed-in user" })).toContainText("user");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Kanban Studio" })).toBeVisible();
});

test("serves security headers and a health check", async ({ page }) => {
  const response = await page.goto("/");
  const headers = response?.headers() ?? {};
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["content-security-policy"]).toMatch(/script-src 'self' 'sha256-/);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect((await api.get("/api/health")).status()).toBe(200);
});

test("edits every card field in the card modal and persists it", async ({ page }) => {
  await signIn(page);
  await addCard(page);
  await page.getByRole("button", { name: "Open Playwright card" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  await dialog.getByLabel("Title").fill("Updated card");
  await dialog.getByLabel("Description").fill("Updated notes");
  await dialog.getByLabel("Assignee").selectOption({ label: "user" });
  await dialog.getByLabel("Priority").selectOption("urgent");
  await dialog.getByLabel("Due date").fill("2031-05-17");
  await dialog.getByLabel("Status").selectOption({ label: "In Progress" });
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("save-status")).toHaveText("Saved");

  await page.reload();
  const card = page.getByTestId("column-in-progress").locator('[data-testid^="card-"]').filter({ hasText: "Updated card" });
  await expect(card).toContainText("urgent");
  await expect(card).toContainText("May 17, 2031");
  await expect(card.getByTitle("Assigned to user")).toBeVisible();
});

test("comments on a card and keeps them after the card moves", async ({ page }) => {
  await signIn(page);
  await addCard(page, "Discussed card");
  await page.getByRole("button", { name: "Open Discussed card" }).click();
  const comments = page.getByRole("region", { name: "Comments" });
  await comments.getByLabel("Add a comment").fill("Needs a design review first.");
  await comments.getByRole("button", { name: "Comment" }).click();
  await expect(comments.getByText("Needs a design review first.")).toBeVisible();
  await page.getByRole("dialog").getByLabel("Status").selectOption({ label: "Done" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByTestId("save-status")).toHaveText("Saved");

  await page.reload();
  await page.getByTestId("column-done").getByRole("button", { name: "Open Discussed card" }).click();
  await expect(page.getByRole("region", { name: "Comments" }).getByText("Needs a design review first.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Card history" })).toContainText("Commented on");
});

test("deleting a card asks for confirmation", async ({ page }) => {
  await signIn(page);
  await addCard(page, "Short-lived card");
  await page.getByRole("button", { name: "Open Short-lived card" }).click();
  await page.getByRole("button", { name: "Delete card" }).click();
  await page.getByRole("group", { name: "Confirm delete" }).getByRole("button", { name: "Delete card" }).click();
  await expect(page.getByText("Short-lived card")).toHaveCount(0);
  await expect(page.getByTestId("save-status")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByText("Short-lived card")).toHaveCount(0);
});

test("persists column rename, add, and delete after reload", async ({ page }) => {
  await signIn(page);
  await page.getByLabel("Column title").first().fill("To do");
  await page.getByLabel("Column title").first().press("Enter");
  await expect(page.getByTestId("save-status")).toHaveText("Saved");
  await page.getByRole("button", { name: "+ Add column" }).click();
  await page.getByLabel("New column title").fill("QA");
  await page.getByRole("button", { name: "Create column" }).click();
  await expect(page.getByTestId("save-status")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByLabel("Column title").first()).toHaveValue("To do");
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);
  await page.getByRole("button", { name: "Delete QA column" }).click();
  await expect(page.getByTestId("save-status")).toHaveText("Saved");
  await page.reload();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(4);
});

test("persists card movement after reload", async ({ page }) => {
  await signIn(page);
  await addCard(page, "Movable card");
  const card = page.locator('[data-testid^="card-"]').filter({ hasText: "Movable card" });
  const target = page.getByTestId("column-in-progress");
  const cardBox = await card.boundingBox();
  const targetBox = await target.boundingBox();
  if (!cardBox || !targetBox) throw new Error("Unable to resolve drag coordinates.");
  await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 120, { steps: 12 });
  await page.mouse.up();
  await expect(target.getByText("Movable card")).toBeVisible();
  await expect(page.getByTestId("save-status")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByTestId("column-in-progress").getByText("Movable card")).toBeVisible();
});

test("AI proposal changes the board only after confirmation and persists", async ({ page }) => {
  await signIn(page);
  await openAiWithProposal(page, "AI approved card");
  const proposedCard = page.getByTestId("card-ai-ai-approved-card");
  await expect(proposedCard).toHaveCount(0);
  await page.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(page.getByRole("region", { name: "AI proposed changes" })).toHaveCount(0);
  await expect(proposedCard).toBeVisible();
  await page.reload();
  await expect(proposedCard).toBeVisible();
});

test("activity lists user and AI changes, newest first", async ({ page }) => {
  await signIn(page);
  await page.getByLabel("Column title").first().fill("Ideas");
  await page.getByLabel("Column title").first().press("Enter");
  await expect(page.getByTestId("save-status")).toHaveText("Saved");
  await openAiWithProposal(page, "AI logged card");
  await page.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(page.getByRole("region", { name: "AI proposed changes" })).toHaveCount(0);
  await page.getByRole("complementary", { name: "AI project assistant" }).getByRole("button", { name: "Close AI assistant" }).click();

  await page.getByRole("button", { name: "Activity" }).click();
  const items = page.getByRole("region", { name: "Activity" }).getByRole("listitem");
  await expect(items.nth(0)).toContainText('AIuser Created card "AI logged card" in Ideas');
  await expect(items.nth(1)).toContainText('user Renamed column "Backlog" to "Ideas"');
  await expect(items.nth(1)).not.toContainText("AI");
});

test("discarding an AI proposal leaves the board unchanged", async ({ page }) => {
  await signIn(page);
  await openAiWithProposal(page, "AI discarded card");
  await page.getByRole("button", { name: "Discard" }).click();
  await page.reload();
  await expect(page.getByText("AI discarded card")).toHaveCount(0);
});

test("AI chat reports provider errors and keeps the prompt", async ({ page }) => {
  await signIn(page);
  await page.route("**/ai/chat", (route) => route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ detail: "Could not reach OpenRouter" }) }));
  await page.getByRole("button", { name: "AI assistant" }).click();
  const input = page.getByLabel("Message the AI assistant");
  await input.fill("Keep this question");
  await input.press("Enter");
  await expect(page.getByText("Could not reach OpenRouter", { exact: true })).toBeVisible();
  await expect(input).toHaveValue("Keep this question");
});

test("failed proposal saves remain reviewable", async ({ page }) => {
  await signIn(page);
  await openAiWithProposal(page, "AI retry card");
  const boardSaves = (url: URL) => url.pathname === BOARD;
  await page.route(boardSaves, async (route) => {
    if (route.request().method() === "PUT") await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "save failed" }) });
    else await route.continue();
  });
  await page.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(page.getByText("Could not save the proposed changes. You can retry or discard them.", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "AI proposed changes" })).toBeVisible();
  await page.unroute(boardSaves);
  await page.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(page.getByRole("region", { name: "AI proposed changes" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("AI retry card")).toBeVisible();
});

test("a stale tab cannot overwrite newer changes and offers a reload", async ({ page, context }) => {
  await signIn(page);
  const otherPage = await context.newPage();
  await otherPage.goto("/?board=board-user");
  await expect(otherPage.getByRole("heading", { level: 1, name: "My board" })).toBeVisible();

  await addCard(page, "Saved first");
  const otherColumn = otherPage.getByTestId("column-done");
  await otherColumn.getByRole("button", { name: /add a card/i }).click();
  await otherColumn.getByPlaceholder("Card title").fill("Stale change");
  await otherColumn.getByRole("button", { name: /add card/i }).click();
  await expect(otherPage.getByText("This board changed in another tab or window", { exact: false })).toBeVisible();

  await otherPage.getByRole("button", { name: "Reload board" }).click();
  await expect(otherPage.getByTestId("column-backlog").getByText("Saved first")).toBeVisible();
  await expect(otherPage.getByText("Stale change")).toHaveCount(0);
  await otherPage.close();
});

test("a new account creates boards and organizations of its own", async ({ browser }) => {
  const account = await signUp(browser, "Nora");
  const { page } = account;
  await expect(page.getByRole("combobox", { name: "Organization" })).toHaveValue(/.+/);
  await expect(page.getByRole("combobox", { name: "Organization" })).toContainText("Nora's workspace");

  await page.getByRole("button", { name: "+ New board" }).click();
  await page.getByLabel("Board name").fill("Release train");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Release train" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Release train" })).toBeVisible();

  await page.getByRole("button", { name: "+ New organization" }).click();
  await page.getByLabel("Organization name").fill("Nora Labs");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Organization" })).toContainText("Nora Labs");
  await expect(page.getByRole("heading", { level: 1, name: "My board" })).toBeVisible();

  // The seeded account cannot see Nora's boards.
  const noraBoard = new URL(page.url()).searchParams.get("board");
  expect((await api.get(`/api/boards/${noraBoard}`)).status()).toBe(404);
  await account.close();
});

test("an admin adds a viewer, who can read but not change the board", async ({ page, browser }) => {
  const viewer = await signUp(browser, "Vera");
  await signIn(page);
  await addCard(page, "Shared card");
  await page.getByRole("button", { name: "Members" }).click();
  const members = page.getByRole("dialog", { name: /Members of/ });
  await members.getByLabel("Add by username or email").fill(viewer.username);
  await members.getByLabel("New member role").selectOption("viewer");
  await members.getByRole("button", { name: "Add member" }).click();
  await expect(members.getByLabel("Role of Vera")).toHaveValue("viewer");
  await members.getByRole("button", { name: "Close" }).click();

  const view = viewer.page;
  // The organization list loads with the page, so the new membership shows after a reload.
  await view.reload();
  await view.getByRole("combobox", { name: "Organization" }).selectOption({ label: "user's workspace" });
  await expect(view.getByRole("heading", { level: 1, name: "My board" })).toBeVisible();
  await expect(view.getByText("Shared card")).toBeVisible();
  await expect(view.getByText(/viewer · read only/)).toBeVisible();
  await expect(view.getByRole("button", { name: "AI assistant" })).toHaveCount(0);
  await expect(view.getByRole("button", { name: /add a card/i })).toHaveCount(0);
  await view.getByRole("button", { name: "Open Shared card" }).click();
  await expect(view.getByRole("dialog").getByLabel("Title")).toBeDisabled();

  // The server enforces the role too.
  const board = await (await view.request.get(BOARD)).json() as BoardDocument;
  const attempt = await view.request.put(BOARD, { data: { version: board.version, columns: board.columns, cards: [] } });
  expect(attempt.status()).toBe(403);

  await page.getByRole("button", { name: "Members" }).click();
  await page.getByRole("dialog", { name: /Members of/ }).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("dialog", { name: /Members of/ }).getByText("Vera")).toHaveCount(0);
  await viewer.close();
});

test("Google sign-in redirects with PKCE and reports callback errors", async ({ page }) => {
  const { google } = await (await api.get("/api/auth/providers")).json() as { google: boolean };
  test.skip(!google, "Google sign-in is not configured on this server");

  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in with Google" })).toHaveAttribute("href", "/api/auth/google/login");
  // Checked without following the redirect: Playwright does not route a navigation's redirect target.
  const redirect = await api.get("/api/auth/google/login", { maxRedirects: 0 });
  expect(redirect.status()).toBe(302);
  const location = new URL(redirect.headers()["location"]);
  expect(location.origin).toBe("https://accounts.google.com");
  const params = location.searchParams;
  expect(params.get("response_type")).toBe("code");
  expect(params.get("code_challenge_method")).toBe("S256");
  expect(params.get("redirect_uri")).toMatch(/\/api\/auth\/google\/callback$/);
  for (const name of ["client_id", "state", "nonce", "code_challenge"]) expect(params.get(name)).toBeTruthy();

  await page.goto("/api/auth/google/callback?code=fake&state=forged");
  await expect(page.getByText("Google sign-in failed. Try again.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in to Kanban Studio" })).toBeVisible();
  await page.goto("/api/auth/google/callback?error=access_denied");
  await expect(page.getByText("Google sign-in was cancelled.")).toBeVisible();
});
