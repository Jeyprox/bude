# ADR 0007: Integer-Cents Shared Finances & Debt Simplification

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Shared expenses (groceries, rent, utilities, household supplies) are one of the most heavily paywalled areas in Flatastic and Splitwise. Floating-point arithmetic causes rounding bugs, and pairwise IOUs quickly become confusing in a 3+ person flat.

## Decision

- **Integer Cents:** Store all monetary values as integers (`amountCents`, `shareCents`). Uneven splits distribute remainder cents deterministically (e.g., 1000¢ ÷ 3 → 334¢, 333¢, 333¢) so splits always sum exactly to `amountCents`.
- **Split Modes:** Support equal splits across all or a subset of roommates, plus custom exact-amount splits.
- **Debt Simplification:** Compute each member's net balance from the ledger and run a deterministic greedy simplification algorithm to minimize the number of transfer payments required to settle up.
- **Settlements:** Model "Settle Up" as a first-class expense entry (`isSettlement: true`) so the ledger remains append-only and auditable.
- **Recurring Expenses:** Store recurring templates (`recurringExpenses`) and auto-generate expense entries on schedule via a Convex cron job.
- **Shopping List Handoff:** Support a one-tap **"Checkout to Expense"** action from checked shopping list items, pre-filling the expense form with the purchased items.

## Alternatives Considered

- **Floating-Point Currency Amounts:** Simpler UI binding, but prone to 1-cent drift and balance mismatches.
- **Pairwise Debt Tracking Only:** Easier to compute, but results in redundant circular payments (A→B, B→C, C→A).
- **Multi-Currency & Receipt Photos in MVP:** Useful for travel, but unnecessary complexity for a single-currency flat MVP; deferred to v2.

## Consequences

- **Positive:** Mathematically exact balances, minimal settle-up transfers, automated recurring bills, and frictionless grocery-to-expense logging.
- **Negative:** Single currency per flat in MVP; recurring expense crons must be idempotent to avoid duplicate monthly entries.
