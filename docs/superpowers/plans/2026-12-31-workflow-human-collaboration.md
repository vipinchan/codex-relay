# Workflow Human Collaboration Implementation Plan

> Execute test-first against existing Codex and Relay services; retain actual pilot instance.

**Goal:** Deliver approved COLLAB-01–05 and ASK-01–05 from G3 backlog V1.4.
**Architecture:** Reuse existing structured input requests, Bot message activity, native Thread, workflow attempt state and submission gates. A producer that asks a real structured question enters collaboration on terminal Turn; no implicit acceptance. Return an unapproved candidate to the original Session with an explicitly superseded prior attempt. No parallel execution engine or storage layer.
**Tech Stack:** TypeScript, SQLite Relay store, React Native shared input panel, Vitest.
**Spec:** G3\_会话统一交互优化待办\_20261230.md, V1.3/V1.4 approved implementation 11:19.

- [ ] Test automatic stage request and answer -> same native Thread -> waiting collaboration -> manual submit, and unchanged uninterrupted automatic behavior. Reuse existing app/server approval callback and store transition; persist answer in activity.
- [ ] Test return-to-collaboration endpoint with current revision, old candidate immutable, same Session and Thread, stale decision rejected; continuing and explicit resubmission. Reuse existing run actions and collaboration routes.
- [ ] Test structured request selector for valid unresolved request and resolved/stale rows, surface shared InputRequestSheet in Bot/Group/Pipeline chat; only true request opens; answer and cancel via original approval API; refresh status.
- [ ] Place return-to-collaboration / retry at visible node action area. Keep submitted review read-only unless explicitly reopened. Verify user can reach correct file and submit.
- [ ] Validate targeted server + mobile tests, typechecks, build mobile then Mac and test with real Codex in independent client. Do not change formal app, approval history or current pilot configuration. Resume G2 only by user.
