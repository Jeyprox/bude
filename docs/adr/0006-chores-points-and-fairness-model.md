# ADR 0006: Points-Based Chores, Tallies & Fairness Model

- **Status:** Accepted (Refined 2026-12-13)
- **Date:** 2026-12-12

## Context

Shared flats mix different kinds of household work:

- **Scheduled chores** (_Clean bathroom weekly_, _Vacuum every 7 days_) that need due dates and reminders.
- **Event-driven / tally chores** (_Empty dishwasher_, _Take out trash_, _Carry water crates_) that happen whenever needed — forcing a fixed calendar interval onto them creates fake "Overdue" noise.
- **One-off tasks** (_Defrost freezer_, _Assemble shelf_) that should archive once done.

Furthermore, a single global point balance hides per-chore imbalance (e.g., racking up points on quick tasks while avoiding harder ones), and all-time points without a rolling view can make old contributions overshadow recent effort.

## Decision

### 1. Unified Chore Schedule Types

Every chore in `chores` specifies a `scheduleType`:

- **`recurring`** — has `intervalDays` (`1–365`) and `nextDueAt`. Completing advances `nextDueAt = now + intervalDays`.
- **`anytime`** (Tally chore) — has no due date (`intervalDays` and `nextDueAt` omitted). Never goes overdue; sits ready for one-tap logging anytime and increments both the chore's tally and the roommate's points (e.g., `1` pt for a pure tally or weighted like `5` pts).
- **`one_off`** — has no repeat interval. Completing sets `archivedAt = now` (hiding it from active tasks while preserving its `choreLogs` entry). Undoing within 24 hours clears `archivedAt` and restores the task.

### 2. Assignment & Smart Rotation Modes

Every chore specifies an `assignmentMode`:

- **`open`** (default) — open to any roommate (`assignedTo` omitted).
- **`fixed`** — statically owned by `assignedTo`.
- **`rotating`** — tracks whose turn is next in `assignedTo` using **Smart Rotation** rather than naive time-based round-robin. When creating a rotating chore (without a manual starting pick) or completing one, eligible active (non-away) roommates — excluding `completedBy` when other active roommates exist — are ranked by:
  1. **Fewest currently assigned active chores** (prevents multiple chores piling onto one person at once).
  2. **Lowest recent earned points (30-day window)** (gently steers upcoming turns toward whoever is behind on fairness).
  3. **Longest since they last completed this specific chore** (prevents getting stuck with the same chore repeatedly).
  4. **Earliest `joinedAt`** (deterministic tie-breaker).

### 3. Completion & Credit Attribution (Flatastic-Style Prompt)

- Tapping a chore that is `open` or assigned to the current user logs it immediately for the current user (1 tap + 6-second Undo toast).
- Tapping a chore assigned to **another** roommate opens a native confirmation dialog asking whether to credit **"I did it"** (awards points to the caller) or **"\<Assignee\> did it"** (awards points to the assignee on their behalf).
- Every completion records `completedBy` (who receives points) and `loggedBy` (who tapped it, when logged on behalf of a roommate) in `choreLogs`.
- Completions can be undone within 24 hours by the credited member, the logger, or a flat admin.

### 4. Global Fairness Balance + Per-Chore Tallies + Time Window

- **Fairness Window Toggle:** Users can switch the Chores overview between **Last 30 days** (default) and **All-time**.
  - **Last 30 days:** Computes fairness and per-chore tallies from `choreLogs` since `max(now - 30d, flat.choresResetAt ?? 0)`. Active (non-away) members are compared against the active average.
  - **All-time:** Computes fairness from `choreLogs` since `flat.choresResetAt ?? 0` **plus** `membership.pointsBaseline`, preserving exact Away Mode re-entry and new-member join baselining.
- **Admin Reset:** Flat admins can reset the scoreboard (`flat.choresResetAt = now`, zeroing all `memberships.pointsBaseline`), keeping historical `choreLogs` intact for audit/history while starting fairness fresh.
- **Per-Chore Tallies:** Each chore surfaces who did it last and per-roommate completion counts within the selected window (e.g., `Alex ×3, Fynn ×2`), making informal turn-taking obvious without forcing rigid schedules.

### 5. Vacation / Away Mode

- While `membership.isAway` is `true`, the roommate is excluded from chore reminders, rotation turns, and fairness drift.
- When a new roommate joins or returns from Away Mode, `pointsBaseline` is adjusted to the flat's current active all-time average (since `choresResetAt`).

## Alternatives Considered

- **Separate Flat-Level "Tally Mode" vs "Points Mode":** Splits the mental model and prevents a flat from mixing weekly cleaning with an anytime dishwasher tally.
- **Strict Round-Robin Only:** Brittle when roommates travel or swap tasks.
- **All-Time Only (No Rolling Window):** Lets months-old points mask recent slacking.

## Consequences

- **Positive:** One simple chore primitive handles scheduled cleaning, dishwasher/trash tally lists, and one-off flat tasks seamlessly; native credit prompt matches Flatastic's familiar UX; 30-day default keeps fairness fresh while All-time preserves Away Mode baselining.
- **Negative:** Slight schema expansion on `chores` (`scheduleType`, `assignmentMode`, `archivedAt`), `choreLogs` (`loggedBy`), and `flats` (`choresResetAt`), with optional fields defaulting cleanly for existing records (`scheduleType ?? 'recurring'`, `assignmentMode ?? (assignedTo ? 'fixed' : 'open')`).
