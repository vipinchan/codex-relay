# Shared task session implementation plan

**Goal:** V1.9, implement the approved shared-session task mode with independent review.
**Architecture:** Extend existing fanout manifest with an optional shared session mode. Legacy mode is independent. Reuse the canonical conversation binding and historical conversation references; only the current task owns the live binding. Reuse existing collaboration and review endpoints, no separate runtime.
**Spec:** docs/superpowers/specs/2026-12-31-shared-task-session-design.md

- [ ] Add API fixture proving one Thread across task submissions, explicit approval before next task, same work directory, preserved task digests; verify red.
- [ ] Extend schema, planFanout, store, runtime dispatch and conversation association. Validate JSON and forbid overlapping shared paths. Verify green including old fanout, pause/retry.
- [ ] Split template mode and manifest selectors, display stage session and task-specific review. Preserve historical records; test configuration and navigation.
- [ ] Run targeted tests and both typechecks; build isolated clients and verify with a new synthetic workflow without changing existing PPT run.
