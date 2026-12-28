import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { BoardDocument } from "../src/lib/boardApi";

const defaults = (): BoardDocument => ({ user: { id: "user", username: "user" }, board: { id: "board-user", userId: "user", version: 0, columns: ["Backlog", "Selected for Development", "In Progress", "Done"].map((title, position) => ({ id: ["backlog", "selected-for-development", "in-progress", "done"][position], title, position })), cards: [] } });
let api: APIRequestContext;
let original: BoardDocument;
test.describe.configure({ mode: "serial" });
// Writes a whole board through the API, using the current version so the save is not rejected as stale.
const replaceBoard = async (document: BoardDocument) => {
  const { board } = await (await api.get("/api/board")).json() as BoardDocument;
  const response = await api.put("/api/board", { data: { ...document, board: { ...document.board, version: board.version } } });
  expect(response.ok()).toBe(true);
};
let cspViolations: string[];
test.beforeEach(async ({ playwright, baseURL, page }) => {
  // Every flow must work under the server's Content-Security-Policy; Chromium reports blocked content as console errors.
  cspViolations = [];
  page.on("console", (message) => {
    if (message.type() === "error" && message.text().includes("Content Security Policy")) cspViolations.push(message.text());
  });
  api = await playwright.request.newContext({ baseURL: baseURL?.replace("localhost", "127.0.0.1") });
  await api.post("/api/login", { data: { username: "user", password: "password" } });
  original = await (await api.get("/api/board")).json() as BoardDocument;
  await replaceBoard(defaults());
});
test.afterEach(async () => {
  await replaceBoard(original);
  await api.dispose();
  expect(cspViolations).toEqual([]);
});
const signIn = async (page: Page) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("user");
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Kanban Studio", exact: true })).toBeVisible();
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
  await page.route("**/api/ai/chat", (route) => route.fulfill({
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
test("loads the four standard columns", async ({ page }) => {
  await signIn(page);
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(4);
});
test("serves security headers and a health check", async ({ page }) => {
  const response = await page.goto("/");
  const headers = response?.headers() ?? {};
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["content-security-policy"]).toMatch(/script-src 'self' 'sha256-/);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect((await api.get("/api/health")).status()).toBe(200);
});
test("persists card creation and editing after reload", async ({ page }) => {
  await signIn(page);
  await addCard(page);
  await page.reload();
  await expect(page.getByText("Playwright card")).toBeVisible();
  const card = page.locator('[data-testid^="card-"]').filter({ hasText: "Playwright card" });
  const cardId = await card.getAttribute("data-testid");
  if (!cardId) throw new Error("Card test id was missing.");
  await card.getByRole("button", { name: "Edit Playwright card" }).click();
  await page.getByRole("textbox", { name: "Card title" }).fill("Updated card");
  await page.getByRole("textbox", { name: "Card details" }).fill("Updated notes");
  await page.getByTestId(cardId).getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("save-status")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByText("Updated card")).toBeVisible();
  await expect(page.getByText("Updated notes")).toBeVisible();
});
test("persists column rename, add, and delete after reload", async ({ page }) => {
  await signIn(page);
  await page.getByLabel("Column title").first().fill("To do");
  await page.getByLabel("Column title").first().press("Enter");
  await expect(page.getByTestId("save-status")).toHaveText("Saved");
  await page.getByRole("button", { name: "Add column" }).click();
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
  await expect(items.nth(0)).toContainText('AICreated card "AI logged card" in Ideas');
  await expect(items.nth(1)).toContainText('Renamed column "Backlog" to "Ideas"');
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
  await page.route("**/api/ai/chat", (route) => route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ detail: "Could not reach OpenRouter" }) }));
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
  const boardSaves = (url: URL) => url.pathname === "/api/board";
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
  await otherPage.goto("/");
  await expect(otherPage.getByRole("heading", { name: "Kanban Studio", exact: true })).toBeVisible();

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
