# ADR 0007: Integer-Cents Shared Finances & Debt Simplification

- **Status:** Accepted (Refined 2026-12-13)
- **Date:** 2026-12-12

## Context

Shared expenses (groceries, rent, utilities, household supplies) are one of the most heavily paywalled areas in Flatastic and Splitwise. Floating-point arithmetic causes rounding bugs, roommates need flexible ways to exclude people or weight shares (e.g., room size or couples), and pairwise IOUs quickly become confusing in a 3+ person flat.

## Decision

### 1. Integer Cents & Four Split Modes

- Store all monetary values as integers (`amountCents`, `shareCents`).
- Support four split modes on both **Expenses** and **Recurring Bills**, all resolving deterministically to `expenseSplits` rows summing strictly to `amountCents`:
  - **`equal`** — splits evenly across any chosen subset of roommates (deselecting uninvolved roommates cleanly), distributing remainder cents deterministically in sorted `userId` order.
  - **`exact`** (stored as `'custom'` / `'exact'`) — exact cent amounts per roommate, validated to sum strictly to `amountCents`.
  - **`shares`** — proportional weights (e.g., `1`, `2`, or room m² like `18.5`), converted to exact integer cents using the largest-remainder (Hamilton) method with deterministic `userId` tie-breaking. Zero-weight roommates are excluded.
  - **`percent`** — percentage shares summing to `100%` (supporting up to 2 decimal places via basis points), converted to exact integer cents using the largest-remainder method.

### 2. Debt Simplification & Direct Pairwise Toggle

- Each flat has a `simplifyDebts` setting (default `true`, toggleable by any flat member in **Balances**):
  - **Simplified (default):** Computes net balances (`paid - owed`), runs an **exact-match pass** first (pairing any debtor and creditor with identical amounts to save extra transfers in 4+ person flats), then applies deterministic **greedy matching** over remaining balances.
  - **Direct Pairwise:** Computes net bilateral obligations directly between each `{A, B}` pair from individual expenses and settlements without 3rd-party circular cancellation.

### 3. Settlements, Partial Paybacks & High-Trust Editing

- **Settlements:** Modeled as append-only expense entries (`isSettlement: true`, `paidBy = fromUserId`, single split `userId = toUserId`). Tapping **Settle** opens a pre-filled Settle Up sheet supporting both full and partial paybacks.
- **High-Trust Editing:** Any flat member can edit an existing non-settlement expense (title, amount, payer, split mode/participants, date, category, note). Deletion remains restricted to the payer or a flat admin.
- **Metadata & Backdating:** Expenses support optional `category` (`groceries` | `rent` | `utilities` | `household` | `dining` | `other`), optional `note`, and `expenseDate` (defaulting to `createdAt`, allowing backdating past receipts).

### 4. Recurring Expenses & Shopping List Handoff

- Store recurring templates (`recurringExpenses`) supporting all four split modes and auto-generate expense entries on schedule via an idempotent daily Convex cron job (`convex/crons.ts`).
- Support one-tap **"Checkout to Expense"** from checked Shopping List items.

## Alternatives Considered

- **Floating-Point Currency Amounts:** Prone to 1-cent drift and balance mismatches.
- **Strict Payer-Only Editing:** Creates friction in high-trust flats when a roommate spots a missing exclusion or typo.
- **Multi-Currency & Receipt Photos in MVP:** Deferred to v2 to keep the MVP fast and uncluttered.

## Consequences

- **Positive:** Mathematically exact balances across 4 split modes, Splitwise-grade clarity ("You lent / You owe / Not involved"), choice between exact-match simplified transfers and direct pairwise debts, partial settlements, and automated recurring bills.
- **Negative:** Slight schema expansion on `flats` (`simplifyDebts`), `expenses` (`category`, `note`, `expenseDate`, `splitType`), and `recurringExpenses` (`category`, `splitWeights`), all optional for seamless backwards compatibility.
