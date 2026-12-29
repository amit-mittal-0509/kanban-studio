# Frontend Guide

## Current app

- This is a Next.js App Router app using TypeScript, React, and CSS in `src/app/`.
- `src/app/page.tsx` renders `AuthenticatedApp`. `layout.tsx` and `globals.css` define the shared page shell and styles.
- `src/components/`:
  - `AuthenticatedApp` checks the session and switches between `SignInForm` (sign-in and sign-up) and `Workspace`.
  - `Workspace` loads organizations and boards, keeps the open board in the URL (`?board=<id>`), and saves boards. It renders `Sidebar` (organization switcher, boards, create forms, signed-in user) and `MembersPanel`.
  - `KanbanBoard` wires board updates to drag and drop (`@dnd-kit`), `BoardHeader`, the columns, `CardDetailModal`, `ActivityPanel` (recent board changes), and `AiChatSidebar`. Viewers get a read-only board.
  - `KanbanColumn`, `KanbanCard`, `KanbanCardPreview` (`CardFace`), and `NewCardForm` render the board pieces. `Modal` is the shared accessible dialog.
- `src/lib/`:
  - `kanban.ts` defines board types, demo data used by tests, and pure board updates (move, add/update/delete card, move to a column, add/rename/delete column).
  - `useSavedBoard.ts` applies updates optimistically and saves them in order, exposing saving and error state.
  - `http.ts` has `request`, which sends JSON with the session cookie and rejects with `ApiError` carrying the server's message.
  - `authApi.ts`, `workspaceApi.ts` (organizations, members, roles, boards, comments), `boardApi.ts`, `aiApi.ts`, and `activityApi.ts` wrap the backend API. `boardApi.ts` also converts between the API document and UI state; `aiApi.ts` applies confirmed AI proposals; `activityApi.ts` turns events into sentences.
- Unit tests live beside source as `*.test.ts` / `*.test.tsx`; shared Vitest setup is in `src/test/`.
- Browser tests are in `tests/` and use Playwright.

## Commands

- `npm run dev` starts the local Next.js development server.
- `npm run lint` runs ESLint.
- `npm run test:unit` runs Vitest once.
- `npm run test:e2e` runs Playwright. Set `E2E_BASE_URL` (for example `http://127.0.0.1:8000`) to run it against a running container.
- `npm run test:all` runs unit and browser tests.
- `npm run build` creates the static export in `out/`, which the Docker build copies into the backend.

## Conventions

- Keep UI components in `src/components/`, app routes and global styling in `src/app/`, and reusable board logic in `src/lib/`.
- Keep board operations in `src/lib/kanban.ts`, independent of rendering, and keep `fetch` calls in the `src/lib/*Api.ts` modules.
- Add or update unit tests for board logic and components, and Playwright coverage for user-visible flows.
- Follow the project root `AGENTS.md` for product decisions, visual palette, and coding standards.
