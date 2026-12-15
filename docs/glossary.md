# Glossary

Shared domain and technical vocabulary for **bude**. Use these exact terms consistently across code, Convex schema tables, UI copy, and documentation.

---

## Domain Terms

### Flat

The top-level shared household workspace (WG / apartment). All shopping items, chores, expenses, and memberships belong to a single flat.

### Membership

The relationship linking a `User` to a `Flat`, including their role (`admin` | `member`), join timestamp, and Away/Vacation status.

### Invite Code

A short, human-typable 6-character code generated for a `Flat` so new roommates can join without needing a third-party OAuth invite flow.

### Away Mode (Vacation Mode)

A per-membership toggle (`isAway`) indicating a roommate is temporarily absent from the flat. While active, the member is excluded from chore reminders and fairness drift; upon returning, their point baseline is adjusted to the flat's active average.

### Shopping Item

An entry on the flat's single shared shopping list, with a name, optional `category` / store tag (e.g., Produce, Dairy, dm), optional `quantity` and `note`, and check-off metadata (`isChecked`, `checkedBy`, `checkedAt`).

### Item Catalog

A per-flat history of previously added shopping items (normalized name, default category, default store, usage count, and denormalized latest known price) used to power fast autocomplete, cart estimates, and price history lookups.

### Unit Price

The price of a single unit of a `Shopping Item`, stored in integer cents in the flat's base currency (`flat.currency`). Count-style quantities (e.g., `2x`) multiply the `Unit Price` to estimate line totals without skewing historical unit prices.

### Price Observation

An immutable historical record in `itemPriceHistory` linking an `Item Catalog` entry to a confirmed `Unit Price` (`priceCents`), optional `store`, optional `quantity` context label, optional `expenseId`, and timestamp (`recordedAt`). Powers per-store price comparisons and price development charts.

### Checkout to Expense

A one-tap handoff from the Shopping List that takes the checked items, clears them, and opens a pre-filled **Expense** form (with an optional itemized price breakdown that auto-sums the total while allowing manual overrides) so groceries can be split immediately and confirmed item prices are saved as `Price Observations`.

### Chore

A shared household task with a `title`, `points` value, `scheduleType` (`recurring` | `anytime` | `one_off`), and `assignmentMode` (`open` | `fixed` | `rotating`).

### Anytime Chore (Tally Chore)

A `Chore` with `scheduleType: 'anytime'` and no due date or repeat interval (e.g., _Empty dishwasher_, _Take out trash_). It never goes overdue and can be tapped anytime to increment its per-chore tally and award points.

### One-Off Chore

A `Chore` with `scheduleType: 'one_off'` that archives itself (`archivedAt`) upon completion while preserving its `Chore Log` points. Undoing within 24 hours un-archives it.

### Assignment Mode

How ownership works for a `Chore`: `open` (anyone can claim), `fixed` (statically assigned to one roommate), or `rotating` (automatically advances `assignedTo` to the next active roommate after each completion).

### Chore Log

An immutable completion record created whenever a roommate marks a `Chore` as done, capturing `completedBy` (who receives the points), optional `loggedBy` (when checked off on another roommate's behalf), `pointsAwarded`, and `completedAt`.

### Per-Chore Tally

A per-chore breakdown of who completed that specific task most recently and how many times each roommate has done it within the active `Fairness Window`.

### Fairness Window

The time range used to compute `Fairness Balance` and `Per-Chore Tallies` — toggleable between **Last 30 days** (default) and **All-time** (bounded by the flat's optional `choresResetAt` admin reset).

### Fairness Balance

A member's relative chore standing compared to the flat's average active points within the selected `Fairness Window` (accounting for join dates and `Away Mode` baselining in All-time view), showing who is ahead or behind on household work.

### Nudge

A manual push notification sent by one roommate to remind the flat (or a specific assignee) about a due or overdue `Chore`.

### Expense

A financial ledger entry recording who paid (`paidBy`), the total in integer cents (`amountCents`), optional `category`, `note`, and `expenseDate` (for backdating), and how it is divided across roommates via `Expense Splits` (`equal` | `custom` | `shares` | `percent`).

### Expense Split

A member's individual share (`shareCents`) of an `Expense`. The sum of all `shareCents` for an expense must always equal `amountCents`. Uninvolved roommates simply have no split row (or zero weight).

### Recurring Expense

A template for periodic shared bills (e.g., monthly rent split by room m² `shares`, WiFi, utilities) that a Convex cron job converts into regular `Expense` entries on a fixed schedule.

### Net Balance

A member's total paid amount minus their total owed shares across all non-deleted `Expenses` and `Settlements` in a flat. Positive means the flat owes them; negative means they owe the flat.

### Debt Simplification

A deterministic algorithm (exact-match pass followed by greedy matching) over all members' `Net Balances` that minimizes the transfers needed to bring everyone's balance to zero. Flats can optionally toggle to **Direct Pairwise Debts** to view bilateral `A ↔ B` balances without 3rd-party cancellation.

### Settlement

A first-class `Expense` record marked `isSettlement: true` that records a full or partial real-world payback between two roommates, reducing their `Net Balances` without mutating historical expenses.

---

## Technical Terms

### Convex

The reactive TypeScript backend platform used for database tables, server queries/mutations/actions, scheduled crons, real-time WebSocket subscriptions, and authentication (`Convex Auth`).

### Query Cache (`convex-helpers/react/cache`)

A lightweight client-side wrapper around `convex/react` that keeps recent query subscriptions alive briefly after a screen unmounts, preventing loading flashes when switching between native tabs.

### Optimistic Update

An immediate local UI state update applied when a Convex mutation is fired (via `withOptimisticUpdate`) before the server confirms, making interactions like checking off items or completing chores feel instantaneous.

### Shopping List Offline Cache (MMKV)

A local key-value cache stored via `react-native-mmkv` that mirrors the active Shopping List and queues offline check-offs so the list remains usable in low-signal supermarkets and reconciles upon reconnect.

### Pure Domain Layer (`src/domain/`)

Framework-agnostic TypeScript modules (zero React, Expo, or Convex runtime imports) containing deterministic business logic (cents splitting, debt simplification, chore fairness) covered by Vitest unit tests.

### NativeTabs

Expo Router's native tab bar navigator, rendering genuine OS tab controls including iOS Liquid Glass styling and native Android navigation chrome.

### Uniwind

Tailwind CSS v4 bindings for React Native used for styling across iOS and Android.

### EAS Development Build

A custom native binary built via Expo Application Services (EAS) that includes native modules (`expo-notifications`, `react-native-mmkv`, etc.) not available in Expo Go, distributed via TestFlight (iOS) and direct APK (Android).

### Oxc (`oxlint` / `oxfmt`)

The Rust-based JavaScript/TypeScript linter and formatter used exclusively for code quality and formatting in this repository.
