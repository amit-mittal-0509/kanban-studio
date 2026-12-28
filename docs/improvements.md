# Kanban MVP vs. Jira Kanban: Enterprise Improvement Plan

This document compares the current Kanban MVP in `frontend/` against a standard Jira Kanban board and outlines every feature needed to reach enterprise grade, along with concrete implementation steps grounded in the existing codebase.

---

## 1. Current MVP vs. Jira Kanban

| Capability | Current MVP (`frontend/`) | Standard Jira Kanban | Gap Severity |
| --- | --- | --- | --- |
| Boards and projects | 1 hardcoded board | Multiple organizations, projects, and boards | Critical |
| Persistence | In-memory React state only (resets on reload) | Durable database with API, transactions, and history | Critical |
| Authentication and RBAC | None | SSO (SAML/OIDC), MFA, project/board roles, permission schemes | Critical |
| Columns and workflow | 5 fixed columns, inline rename only | Configurable columns, add/remove/reorder, status mapping, transition rules | High |
| WIP limits | None | Per-column min/max WIP limits with visual breach alerts | High |
| Card / issue schema | `id`, `title`, `details` | Issue key (`KAN-123`), type, status, priority, assignee, reporter, labels, due date, estimate, custom fields | High |
| Card editing and lifecycle | Add and delete only | Full detail view/modal, inline edits, rich text, soft-delete, archive | High |
| Hierarchy and links | Flat cards | Epics, subtasks, linked issues (`blocks`, `relates to`, `duplicates`) | Medium |
| Search, filters, swimlanes | None | JQL/structured search, quick filters, swimlanes (by assignee, priority, epic) | High |
| Backlog and releases | All cards live on the board | Optional Kanban backlog view and release/version grouping | Medium |
| Collaboration | Single user, no feedback | Comments, @mentions, watchers, attachments, notifications | High |
| Real-time updates | Local state only | Live multi-user sync, conflict handling, presence indicators | Medium |
| Audit trail | None | Immutable activity log of every field and status change | Critical |
| Analytics and reporting | Total card/column count | Cumulative Flow Diagram, Control Chart, Lead/Cycle Time, Throughput | High |
| Automation and integrations | None | Rule engine, REST API, webhooks, Git/CI/Slack integrations | Medium |
| Accessibility and UX | Keyboard drag + ARIA basics | Full keyboard shortcuts, command palette, undo/redo, bulk actions, virtualization | Medium |
| Compliance and ops | Local dev/build + unit/E2E tests | CSP/rate limiting, backups/DR, observability, SOC 2/GDPR controls, CI/CD | Critical |

---

## 2. Roadmap Overview

Implement features in this order so each layer builds cleanly on the previous one:

1. **Foundation**: Persistence, API, editing, soft-delete/archive, richer issue schema
2. **Core Kanban Workflow**: Dynamic columns, WIP limits, search/filters/swimlanes, backlog/releases, links/subtasks, UX power tools
3. **Access Control**: Authentication/SSO, multi-tenant projects/boards, RBAC
4. **Collaboration**: Comments, mentions, notifications, attachments, audit log, real-time sync
5. **Intelligence & Ecosystem**: Flow analytics, automation rules, external API/webhooks/Git integrations
6. **Enterprise Operations**: Security hardening, performance at scale, observability, disaster recovery, CI/CD

---

## 3. Feature-by-Feature Gaps and Implementation Steps

### Phase 1: Data Persistence, Backend API, and Core Issue Management

#### 1. Database Persistence and Backend API
**Why it matters**: Enterprise teams cannot lose state on refresh. All mutations must be durable, validated server-side, and protected against concurrent overwrites.

**Steps**:
1. Choose PostgreSQL with an ORM (Prisma or Drizzle) and add schema files under `frontend/prisma/` (or a dedicated backend service).
2. Model tables for `Board`, `Column` (with `position`), and `Card` (with `columnId`, `position`, `version`, `createdAt`, `updatedAt`, `deletedAt`).
3. Use fractional indexing (e.g., `lexorank`) or spaced integer positions so moving a single card updates one row instead of rewriting the entire column.
4. Create Next.js Route Handlers under `frontend/src/app/api/`:
   - `GET /api/boards/:boardId`
   - `PATCH /api/columns/:columnId`
   - `POST /api/columns/:columnId/cards`
   - `PATCH /api/cards/:cardId` (include `version` for optimistic concurrency checking)
   - `POST /api/cards/:cardId/move`
   - `DELETE /api/cards/:cardId`
5. Validate every request payload with `zod` and return structured HTTP errors (`400`, `404`, `409` on version conflict).
6. Replace the initial `useState(INITIAL_BOARD_STATE)` in `frontend/src/components/KanbanBoard.tsx` with TanStack Query (or SWR) using optimistic updates and rollback on error.
7. Add API integration tests against a test database and update Playwright tests to verify persistence across reloads.

---

#### 2. Card Editing, Detail Modal/Drawer, and Safe Deletion
**Why it matters**: Jira lets users inspect and edit every field without deleting and recreating an item, and prevents accidental data loss.

**Steps**:
1. Extend `frontend/src/lib/board.ts` with `updateCard(state, columnId, cardId, patch)` and unit test it in `frontend/src/lib/__tests__/board.test.ts`.
2. Add a `CardDetailDrawer` (or accessible dialog using Radix UI / Headless UI) opened when clicking a card title.
3. Move title and description editing into the drawer with explicit save/autosave indicators and unsaved-change protection.
4. Upgrade `details` to support Markdown rendering (with strict HTML sanitization) or a rich-text editor (e.g., TipTap).
5. Replace immediate hard-delete on the card icon with a confirmation dialog, and back deletion with soft-delete (`deletedAt`) plus an Archive / Restore view.
6. Keep the drag handle (`GripVertical`) and action triggers as sibling interactive elements to preserve valid ARIA semantics.
7. Add keyboard close (`Escape`), focus trapping, unit tests, and E2E tests covering edit, cancel, archive, and restore flows.

---

#### 3. Rich Issue Schema and Human-Readable Issue Keys
**Why it matters**: Teams reference tickets by short keys (e.g., `KAN-42`) and categorize work by type, priority, owner, labels, and dates.

**Steps**:
1. Expand `Card` in `frontend/src/types/kanban.ts` to include:
   - `key` (unique per project, e.g., `KAN-42`)
   - `type` (`task`, `bug`, `story`, `epic`, `subtask`)
   - `priority` (`lowest`, `low`, `medium`, `high`, `highest`)
   - `assigneeId`, `reporterId`
   - `labels: string[]`
   - `dueDate: string | null`
   - `estimatePoints: number | null`
   - `createdAt`, `updatedAt`, `statusChangedAt`
2. Add database tables for `Label`, `ProjectCounter` (atomic sequence per project for issue keys), and optional `CustomFieldDefinition` / `CustomFieldValue` for enterprise configurability.
3. Update `KanbanCardContent` to display compact badges for issue key, type icon, priority indicator, assignee avatar, and due date status while keeping the card scannable.
4. Add editors for each field inside `CardDetailDrawer` and make dropdowns keyboard accessible.
5. Update `board.test.ts` and Playwright tests for field updates and validation.

---

### Phase 2: Jira Kanban Workflow and Board Controls

#### 4. Dynamic Columns, Status Mapping, and Workflow Rules
**Why it matters**: Real organizations have custom workflows (e.g., Triage, Blocked, Ready for QA, Deploying) and sometimes require transition rules between statuses.

**Steps**:
1. Add pure functions to `frontend/src/lib/board.ts`: `addColumn`, `deleteColumn` (with card migration to a chosen target column), and `reorderColumns`.
2. Add a column settings menu in `KanbanColumn.tsx` for renaming, reordering, and deleting columns (blocked or guided when cards exist).
3. Introduce a separate `Status` entity so one board column can map to multiple workflow statuses (matching Jira's Column <-> Status mapping).
4. Add a `WorkflowTransition` table defining allowed `fromStatusId -> toStatusId` transitions, optional required fields (e.g., resolution required for Done), and role restrictions.
5. Wrap the column list in a horizontal `SortableContext` inside `KanbanBoard.tsx` so admins can drag columns to reorder them.
6. Enforce transition rules both in the UI (highlighting invalid drop targets) and on the server (`422` if violated).

---

#### 5. WIP (Work In Progress) Limits
**Why it matters**: WIP limits are a defining Kanban mechanism for preventing bottlenecks and improving cycle time.

**Steps**:
1. Add `wipMin: number | null` and `wipMax: number | null` to `Column` in types and database schema.
2. Add a WIP configuration modal/popover in the column header settings.
3. Render the column count badge as `count / wipMax` when a max is configured, changing column header styling when `count > wipMax` (or `< wipMin`).
4. Support two enforcement modes at the board level:
   - **Soft limit** (default Jira behavior): highlight column header/border in warning state and still allow the drop.
   - **Hard limit**: reject moving additional cards into a full column with a clear message.
5. Add unit tests for boundary values (`count === wipMax - 1`, `wipMax`, `wipMax + 1`) and E2E tests for drag alerts.

---

#### 6. Search, Quick Filters, and Swimlanes
**Why it matters**: Boards with 100+ issues become unusable without filtering and horizontal grouping.

**Steps**:
1. Add a compact toolbar above the board with:
   - Text search (matches `key`, `title`, `details`)
   - Filter controls for assignee, issue type, priority, label, and due date
   - One-click quick filter toggles (e.g., `Only My Issues`, `Recently Updated`, `High Priority`)
2. Sync active filters to URL query parameters so filtered views are shareable and survive refresh.
3. Add a pure `filterBoard(board, filters)` helper in `frontend/src/lib/board.ts` and push heavy filtering to parameterized SQL queries (`GET /api/boards/:id?q=...&assignee=...`) once backed by a database.
4. Implement swimlane grouping via a `groupBy` option (`none`, `assignee`, `priority`, `epic`, `label`), rendering collapsible horizontal rows across the same column grid.
5. Save user-defined quick filters in a `QuickFilter` table per board.
6. Add unit tests for combined filter predicates and E2E tests for shareable filtered URLs.

---

#### 7. Kanban Backlog and Release Management
**Why it matters**: Jira separates unrefined intake items from active board columns and lets teams group completed work into releases.

**Steps**:
1. Add an optional `inBacklog: boolean` flag (or map a dedicated status to the Backlog view) so intake items stay out of active WIP columns.
2. Build a `/boards/:boardId/backlog` route displaying prioritized backlog items with drag-to-rank and a "Move to board" action.
3. Create a `Release` / `Version` table (`name`, `releaseDate`, `status`) and link `Card.releaseId`.
4. Add a "Release" button on the Done column (matching Jira Kanban) that associates Done cards with a version and archives them off the board view.
5. Add a `/boards/:boardId/releases` page summarizing shipped items per release.

---

#### 8. Subtasks, Checklists, and Issue Links
**Why it matters**: Complex enterprise work requires breaking stories into tasks and tracking cross-card blockers.

**Steps**:
1. Add self-referencing `parentId` on `Card` for epic -> story -> subtask relationships and display child progress (`2/5 done`) on parent cards.
2. Add an `IssueLink` table (`sourceCardId`, `targetCardId`, `linkType`: `blocks`, `is_blocked_by`, `relates_to`, `duplicates`).
3. Render subtasks and linked issues sections inside `CardDetailDrawer`, including quick creation and inline completion toggles.
4. Display a subtle blocked indicator on board cards when an open `is_blocked_by` link exists.
5. Prevent cyclic parent/child and `blocks` graphs server-side during validation.

---

#### 9. Undo/Redo, Bulk Actions, and Keyboard Shortcuts
**Why it matters**: Power users expect fast navigation and safe recovery from accidental changes.

**Steps**:
1. Add a command history stack (client-side ring buffer of inverse actions) supporting `Ctrl+Z` / `Cmd+Z` and `Ctrl+Shift+Z` / `Cmd+Shift+Z`.
2. Add multi-select mode (`Shift+Click` or selection checkbox) with a floating action bar for bulk move, assignee change, priority update, label edit, or archive.
3. Add global keyboard shortcuts (`c` to create card, `/` to focus search, `j`/`k` to move selection, `Esc` to close drawer) using a single shortcut manager that disables shortcuts while typing in inputs.
4. Add a command palette (`Cmd+K` / `Ctrl+K`) for jumping to cards, switching boards, or triggering actions.

---

### Phase 3: Authentication, Authorization, and Multi-Tenancy

#### 10. Authentication, SSO, and Session Security
**Why it matters**: Enterprise adoption requires centralized identity, MFA, and immediate offboarding.

**Steps**:
1. Integrate an OIDC/SAML-capable identity layer (Auth.js / NextAuth with an enterprise IdP such as Okta, Microsoft Entra ID, or Auth0, or WorkOS for turnkey SAML).
2. Add `User`, `Account`, and `Session` tables storing provider subjects, emails, display names, avatars, and deactivation status.
3. Enforce short-lived `HttpOnly`, `Secure`, `SameSite=Lax` session cookies with CSRF protection and server-side revocation on logout or user suspension.
4. Add Next.js middleware/layout guards protecting all `/boards/**` and `/api/**` routes.
5. Support MFA enforcement via the IdP and add automated auth tests covering unauthenticated redirects and expired sessions.

---

#### 11. Multi-Tenancy, Workspaces, and RBAC
**Why it matters**: Enterprises run dozens of teams on separate boards with strict least-privilege access rules.

**Steps**:
1. Add `Organization`, `Project`, `ProjectMember`, and `Board` tables with `organizationId` foreign keys on all tenant-scoped entities.
2. Implement routes for workspace/project switcher (`/projects`), project settings (`/projects/:key/settings`), and multiple boards per project.
3. Define roles (`ORG_ADMIN`, `PROJECT_ADMIN`, `MEMBER`, `VIEWER`) and a centralized permission helper `can(user, action, resource)` (e.g., `board:configure`, `column:rename`, `card:create`, `card:move`, `card:delete`).
4. Enforce `organizationId` scoping and `can(...)` checks inside every API route handler (never rely on hiding UI buttons alone).
5. Consider PostgreSQL Row-Level Security (RLS) as defense-in-depth for tenant isolation.
6. Add authorization test suites verifying cross-tenant access always returns `403` or `404`.

---

### Phase 4: Collaboration and Real-Time Updates

#### 12. Comments, @Mentions, Watchers, and Notifications
**Why it matters**: Context lives alongside the ticket so decisions are searchable instead of buried in chat threads.

**Steps**:
1. Add `Comment` (`cardId`, `authorId`, `body`, `parentCommentId`, `createdAt`, `updatedAt`, `deletedAt`), `CardWatcher`, and `Notification` tables.
2. Add comment endpoints (`GET/POST /api/cards/:id/comments`, `PATCH/DELETE /api/comments/:commentId`) with author/admin authorization.
3. Render comments inside `CardDetailDrawer` with `@mention` autocomplete backed by project members.
4. On comment creation, status change, or assignment, enqueue notification jobs (using BullMQ/Redis or a managed queue) to generate in-app notifications and optional email/Slack digests.
5. Add a header notification bell with unread counts, mark-as-read actions, and per-user notification preferences.

---

#### 13. File Attachments and Immutable Audit Log
**Why it matters**: Regulated enterprises require evidence attachments and a tamper-evident history of who changed what and when.

**Steps**:
1. Add an `Attachment` table storing metadata only (`cardId`, `uploaderId`, `filename`, `mimeType`, `sizeBytes`, `storageKey`, `scanStatus`).
2. Store binary files in S3-compatible object storage (AWS S3, GCS, Cloudflare R2) using short-lived presigned upload/download URLs, strict MIME/size allowlists, and asynchronous malware scanning before marking files downloadable.
3. Add an append-only `AuditEvent` table (`organizationId`, `actorId`, `entityType`, `entityId`, `action`, `diffJson`, `ipAddress`, `userAgent`, `createdAt`).
4. Record an `AuditEvent` inside the same database transaction as every mutation (column rename, card edit, move, role change, deletion).
5. Expose a card-level "Activity" tab in `CardDetailDrawer` and an organization-level filterable audit log export (CSV/JSON) for admins.

---

#### 14. Real-Time Multi-User Synchronization
**Why it matters**: When two people drag or edit cards simultaneously, stale boards cause duplicated effort and lost updates.

**Steps**:
1. Add a real-time transport layer (WebSockets via Socket.IO/PartyKit/Pusher, or Server-Sent Events backed by PostgreSQL `LISTEN/NOTIFY` or Redis Pub/Sub for multi-instance fan-out).
2. Publish domain events (`card.created`, `card.updated`, `card.moved`, `card.deleted`, `column.updated`) after each committed DB transaction.
3. Subscribe per board on the client and patch the TanStack Query cache incrementally using event version numbers.
4. Handle `409 Conflict` responses gracefully by refetching the latest card/board state and notifying the user.
5. Optionally broadcast lightweight presence indicators showing which members are currently viewing the board or a card.

---

### Phase 5: Reporting, Automation, and Integrations

#### 15. Kanban Flow Analytics and Reports
**Why it matters**: Enterprise delivery leaders manage predictability with flow metrics rather than raw card counts.

**Steps**:
1. Track every status transition in a `CardStatusHistory` table (`cardId`, `fromColumnId`, `toColumnId`, `enteredAt`, `exitedAt`).
2. Aggregate daily column snapshots (via scheduled worker or materialized views) to avoid scanning raw events on every chart load.
3. Build a `/projects/:key/reports` page using a charting library (Recharts or ECharts) showing:
   - **Cumulative Flow Diagram (CFD)**: card counts per column over time to spot widening bottlenecks
   - **Control Chart (Cycle Time & Lead Time)**: elapsed time per completed card with mean, median, and percentile lines (e.g., p85)
   - **Throughput**: cards completed per week
   - **Aging WIP**: open cards ordered by days spent in their current column
4. Add date range, issue type, and assignee filters plus CSV export.

---

#### 16. Automation Rules, Public API, and External Integrations
**Why it matters**: Jira acts as a central hub connected to source control, CI/CD, and chat tools.

**Steps**:
1. Build an event-driven rule engine (`AutomationRule`: `trigger`, `conditions`, `actions`, `enabled`) executed asynchronously from the domain event bus (e.g., "When moved to Review, assign QA lead and notify Slack").
2. Add guardrails against infinite loops (max chain depth per correlation ID) and record execution logs for debugging.
3. Publish a versioned, documented REST API (`/api/v1/**` with OpenAPI 3.1 spec) supporting scoped, hashed API tokens for service accounts.
4. Add outbound signed webhooks (HMAC-SHA256 signature header, exponential backoff retries, dead-letter queue, delivery history UI).
5. Build inbound integrations for GitHub/GitLab (link commits and PRs via issue key in branch/PR titles, optionally auto-transition cards when PRs merge).

---

### Phase 6: Enterprise Non-Functional Requirements

#### 17. Security Hardening and Compliance
**Steps**:
1. Configure strict HTTP security headers in `next.config.ts` (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`).
2. Sanitize all user-supplied HTML/Markdown (e.g., DOMPurify) and enforce parameterized queries everywhere.
3. Add rate limiting (Redis sliding window / edge WAF) on authentication, search, upload, and mutation endpoints.
4. Encrypt data in transit (TLS 1.2+) and at rest (DB and object storage KMS encryption); manage secrets through a vault or cloud secret manager.
5. Implement GDPR/compliance tooling: data retention policies, tenant data export, user anonymization/deletion workflows, and periodic dependency/SAST/DAST scanning in CI (Dependabot/Renovate, CodeQL, `npm audit`).

---

#### 18. Performance and Scalability
**Steps**:
1. Virtualize long columns with `@tanstack/react-virtual` and paginate Done/Archive views using cursor pagination so rendering stays smooth with thousands of cards.
2. Add composite database indexes matching real queries (`(board_id, column_id, position)`, `(project_id, key)`, `(column_id, deleted_at)`), plus PostgreSQL full-text or trigram indexes for fast search.
3. Memoize card/column components carefully and move filter computations to `useMemo` or server-side endpoints.
4. Add Redis caching for hot read paths (board configuration, permission sets, report aggregates) with explicit invalidation on writes.
5. Run load tests (k6 or Artillery) simulating concurrent board loads and card moves to validate p95 latency targets.

---

#### 19. Observability, Reliability, and CI/CD
**Steps**:
1. Add structured JSON logging (e.g., `pino`) with request IDs, tenant IDs, and redacted PII.
2. Instrument API routes, DB queries, and queues with OpenTelemetry tracing and metrics (latency, error rate, WebSocket connections, queue depth).
3. Integrate error tracking (e.g., Sentry) with source maps for both client and server bundles.
4. Add `/api/health` (liveness) and `/api/ready` (DB/Redis connectivity) endpoints.
5. Configure automated database backups with point-in-time recovery (PITR) and schedule regular restore drills to meet defined RPO/RTO targets.
6. Set up CI/CD (GitHub Actions) running typecheck, lint, unit tests, migration checks, Playwright E2E tests, container image scans, and automated accessibility audits (`@axe-core/playwright`) on every pull request, with staged/canary deployments and instant rollback.

---

## 4. Recommended Next Milestone

If evolving this MVP incrementally, prioritize these four additions first for the highest practical value:

1. **PostgreSQL + Prisma API persistence** (moves off in-memory state with safe optimistic concurrency).
2. **Card detail drawer with editing, soft-delete/archive, and Markdown details**.
3. **Rich issue schema (`key`, `type`, `priority`, `assignee`, `labels`, `dueDate`) plus search and quick filters**.
4. **Configurable WIP limits and column management (add/reorder/delete)**.
