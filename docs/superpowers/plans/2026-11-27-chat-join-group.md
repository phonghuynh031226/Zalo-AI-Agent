# Chat join group Implementation Plan

> Execute inline with superpowers:executing-plans. Spec: ../specs/2026-11-27-phase-4b-chat-design.md, narrowed by user's latest request to join-by-link only.

Goal: chủ active gửi link nhóm trong Zalo, xem preview và xác nhận để join một lần, không dùng terminal PoC. No friend events/auto accept/group send/scheduler/unfriend integration. Same SDK session/listener. No real service calls during coding.

Architecture: local parser trước privacy/Gemini/history; service chat join; SQLite pending actions/audit/breaker/quota; optional typed gateway methods for existing test doubles. Migration4; no automatic group binding for unrelated future features.

Ruling: work in current workspace on codex/phase-4b preserving uncommitted PoC fixes; no stash/reset/merge/commit/new worktree losing those fixes.

- [x] Write RED chat integration tests: preview/confirmation/cancel/expiry; raw links never reach AI/history; auth/isolation/dedupe/revoke; unknown and restart do not rejoin; quota and restriction breaker.
- [x] Add migration4/schema and focused db/group-join-store.ts for pending state/audit/day cap/breaker. Wire Store recovery/purge; config TTL/customer/system caps. Add admin reset only for this breaker.
- [x] Verify installed getGroupLinkInfo({link}), joinGroupLink(link), getGroupInfo(id), getOwnId() contracts. Gateway methods reuse serialized pacing and recheck canSend immediately before join. No retry. Typed safe results, no raw logs.
- [x] Local link parser/service actions bound to same owner/customer/account, immutable backend-created pending payload. No content/link to AI. Confirm executes at most once, marks sending before external call, handles approval/already-member conservatively. Cannot claim joined from empty SDK result; one read to verify membership after successful join, no polling.
- [x] Full typecheck/lint/build/test, read-only review, docs README/.env.example/MANUAL_TEST/PROGRESS/API verification/PoC status. No merge, real test performed by user from Zalo after server restart.

Execution: RED chat integration 14 failures before implementation; GREEN after. Review fixed account/group-wide uncertainty atomically at claim, encoded hostname parser consistency (2 RED regressions), and late restriction observer. Final 25 files/293 tests PASS; typecheck/lint/build exit0. Bot launched hidden using saved local session, health200/online, lock matches launched PID; live membership result still awaits user chat/observation. No merge/commit.
