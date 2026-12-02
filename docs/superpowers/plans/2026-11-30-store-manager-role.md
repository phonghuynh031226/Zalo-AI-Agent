# Store Manager Role Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Allow an explicitly granted store-manager account to use normal bot and group functions while denying friend-request actions.

**Architecture:** Keep one `owner` per customer and add `store_manager` as a second active role in the existing allowlist. Authorization returns the role; orchestration blocks only friend-request intent for store managers. The dashboard and CLI provide explicit grant/revoke operations without auto-granting on friendship.

**Tech Stack:** Node.js/TypeScript, SQLite, Fastify, React/Vite, Vitest.

**Spec:** Approved chat design: store manager can use group functions, Gemini, notes/reminders and time; only sending friend requests is denied.

## Global Constraints

- Do not auto-grant access when a Zalo friendship is accepted.
- Preserve the single active owner rule per customer.
- Do not alter existing owner permissions.
- Do not log full UID or message content.
- No new dependencies.

## Review Focus

- Store manager private messages authorize successfully.
- Store manager group send/tag and notes/reminders remain available.
- Store manager friend-request intent is rejected before any Zalo API call.
- Owner behavior and customer isolation remain unchanged.
- Revoking the role immediately stops subsequent messages.

### Task 1: Authorization role model

**Files:**
- Modify: `apps/server/src/types.ts`, `apps/server/src/db/store.ts`, `apps/server/src/db/migration.ts`
- Test: `apps/server/test/store.test.ts`

- [ ] Write failing tests for role returned by `authorize`, store-manager authorization, owner uniqueness, and revoke behavior.
- [ ] Run targeted store tests and verify failure.
- [ ] Add role type/column handling and migration-safe grant/revoke methods (`addStoreManager`, `removeStoreManager`) while leaving `addOwner` unchanged.
- [ ] Run targeted tests and verify pass.

### Task 2: Command policy

**Files:**
- Modify: `apps/server/src/orchestrator.ts`, `apps/server/src/conversation/zalo-actions.ts`
- Test: `apps/server/test/chat-actions-v2.test.ts`, `apps/server/test/orchestrator.test.ts`

- [ ] Add failing tests showing store managers can run group/notes/time actions and friend requests are rejected without calling lookup/request APIs.
- [ ] Implement role-aware policy using the authorized context role; return a safe permission message/code for friend requests only.
- [ ] Run targeted tests and verify pass.

### Task 3: Dashboard and CLI management

**Files:**
- Modify: `apps/server/src/app.ts`, `apps/server/src/cli.ts`, `apps/web/src/api.ts`, `apps/web/src/components/FriendsTab.tsx` (or current account-management component)
- Test: `apps/server/test/auth.test.ts`, `apps/server/test/app-cli.test.ts`

- [ ] Add failing tests for authenticated grant/revoke endpoints and CLI commands with validation and no UID logging.
- [ ] Implement explicit grant/revoke controls; reject attempts to grant a second owner and keep owner data untouched.
- [ ] Add a small dashboard control to grant/revoke the store-manager role.
- [ ] Run targeted tests and verify pass.

### Task 4: Full verification and deployment

**Files:**
- Modify: `docs/PROGRESS.md`, `docs/MANUAL_TEST.md`

- [ ] Run `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm web:build`, and `pnpm test` on VPS.
- [ ] Back up source and SQLite safely, upload only source/build inputs, and never overwrite `.env`, database or Zalo session.
- [ ] Restart `zalo-bot` and `zalo-web` with PM2, save startup state, and verify health plus public dashboard URL.
- [ ] Document how to grant/revoke the role and its exact permission boundary.
