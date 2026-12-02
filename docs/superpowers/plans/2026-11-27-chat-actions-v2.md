# Chat actions v2 implementation plan

Execute inline using executing-plans; approved spec ../specs/2026-11-27-chat-actions-v2.md. Keep current codex/phase-4b and uncommitted fixes. No merge/commit. No friend-events/auto-accept/unfriend integration.

- [x] RED tests for raw link autojoin + stable local group number, raw phone local auto-request, privacy/dedupe.
- [x] Migration5 and focused action store: stable per-customer group numbering with exclusive account/group binding; contacts; action ledger and scheduled group jobs; clarification state and aliases; recover sending->unknown, purge, quotas/breaker.
- [x] Verified SDK gateway methods lookup/request, group members and structured mention send on existing paced queue; no retry, late restriction callbacks.
- [x] Backend local routing for links/phones/group commands, time vs message content, @All default, explicit real member selection/AI candidate hints, ask only if ambiguous; immediate execution/scheduling, /lich and cancellation.
- [x] Scheduler group jobs one-shot, verify membership/auth/binding at send time, grace/unknown/caps; metadata audit and result notification.
- [x] Full checks, read-only review, docs, stop/restart only our own known server safely, online health proof. User observes live side effects by sending their own commands.

Checks: 27 files/324 PASS, typecheck/lint/build exit0. Review fixes have RED/GREEN coverage. Final runtime HTTP200/ok/online and owned lock verified in PROGRESS; no live side effect was sent by agent.
