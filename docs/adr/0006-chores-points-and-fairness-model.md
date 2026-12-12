# ADR 0006: Points-Based Chores & Fairness Model

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Shared flats have different habits around cleaning. Strict round-robin assignments often stall when someone is busy or away, whereas a plain checklist provides no visibility into who is carrying the workload. Flatastic's points + fairness balance is well-liked because it rewards whoever steps up while surfacing imbalances.

## Decision

- Each chore defines a **point value**, a **repeat interval** (`intervalDays`), and an **optional assignee** (`assignedTo`).
- Any active roommate can claim and complete a chore, recording an immutable `choreLogs` entry and advancing `nextDueAt`.
- **Fairness Balance:** Computed from logged points relative to active flatmates.
- **Vacation / Away Mode:** Roommates can toggle `isAway` on their membership. While away, they are excluded from chore reminders and fairness drift. When a new roommate joins or returns from away mode, their point baseline is adjusted to the flat's current average so they are neither penalized nor artificially ahead.

## Alternatives Considered

- **Strict Round-Robin Rotation:** Predictable ownership, but brittle when roommates travel or swap tasks.
- **Simple Recurring Checklist:** Minimal code, but lacks motivation and fairness visibility.

## Consequences

- **Positive:** Flexible day-to-day execution, fair long-term tracking, and humane handling of vacations/new roommates.
- **Negative:** Requires careful pure-domain math and unit tests for away-mode baselining and fairness calculations.
