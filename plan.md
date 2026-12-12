# shäred — MVP Implementation Plan

A cross-platform, native-feeling rebuild of Flatastic without paywalled core features, built for our flat and friends on iOS and Android.

- **Architecture Decision Records:** [`docs/adr/README.md`](docs/adr/README.md)
- **Domain & Technical Glossary:** [`docs/glossary.md`](docs/glossary.md)

---

## 1. Architecture Summary

| Layer               | Choice                                                                                                              | Rationale                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Client**          | React Native + Expo (TypeScript)                                                                                    | Single codebase for iOS & Android with native feel ([ADR 0001](docs/adr/0001-cross-platform-expo-react-native.md))                      |
| **Navigation & UI** | Expo Router (`NativeTabs`), Uniwind, `react-native-gesture-handler`, `react-native-reanimated`, `expo-glass-effect` | Native iOS Liquid Glass tabs & smooth gestures ([ADR 0001](docs/adr/0001-cross-platform-expo-react-native.md))                          |
| **Backend & DB**    | Convex Cloud (free tier)                                                                                            | Real-time reactivity, crons, end-to-end TS ([ADR 0002](docs/adr/0002-convex-backend-and-offline-strategy.md))                           |
| **Client Data**     | Plain `convex/react` + `convex-helpers/react/cache`                                                                 | Native optimistic updates, warm tab cache, no tRPC/TanStack overhead ([ADR 0002](docs/adr/0002-convex-backend-and-offline-strategy.md)) |
| **Offline**         | Convex optimistic UI + MMKV cache for Shopping List                                                                 | Handles basement supermarket dead-zones without full CRDT complexity ([ADR 0002](docs/adr/0002-convex-backend-and-offline-strategy.md)) |
| **Auth**            | Convex Auth (Email OTP / Password) + 6-char Flat Invite Code                                                        | Single vendor, avoids Apple OAuth mandate ([ADR 0003](docs/adr/0003-auth-and-flat-onboarding.md))                                       |
| **Push & Builds**   | Expo Push + Convex crons; EAS Build → TestFlight & direct APK                                                       | Native alerts & frictionless distribution to roommates ([ADR 0004](docs/adr/0004-push-notifications-and-distribution.md))               |
| **Repo & Tooling**  | Single Expo repo (Turborepo-ready boundaries), `pnpm`, `Vitest` + `convex-test`, `Oxc` (`oxlint` + `oxfmt`)         | Fast setup today, clean split if web app is added later ([ADR 0005](docs/adr/0005-repo-structure-and-tooling.md))                       |

---

## 2. Target Folder Structure (Turborepo-Ready)

```text
/
├── convex/                  # Self-contained Convex backend (schema, auth, crons, functions)
├── docs/
│   ├── adr/                 # Architecture Decision Records
│   └── glossary.md          # Shared domain & technical vocabulary
├── src/
│   ├── app/                 # Expo Router routes (NativeTabs: Shopping, Chores, Finances, Flat)
│   ├── domain/              # Pure TS business logic (zero React/RN imports, 100% Vitest-covered)
│   │   ├── finances/        # Cents math, custom splits, greedy debt simplification
│   │   └── chores/          # Fairness balance, away-mode baselining, next-due calculation
│   ├── features/            # Feature UI + Convex hooks (shopping, chores, finances, auth, flat)
│   ├── lib/                 # Convex client, MMKV offline shopping cache, push notification setup
│   └── components/          # Shared native UI primitives (Uniwind + glass/gesture wrappers)
├── tests/                   # Vitest + convex-test integration suites
└── plan.md                  # This implementation plan
```

---

## 3. Core Convex Schema

- `users` — profile (`name`, `avatarColor`), push tokens per device (`pushTokens`)
- `flats` — `name`, `inviteCode` (unique 6-char), `currency`, `createdAt`
- `memberships` — `flatId`, `userId`, `role`, `isAway`, `awaySince`, `pointsBaseline`, `joinedAt`
- `shoppingItems` — `flatId`, `name`, `category`, `quantity`, `note`, `isChecked`, `checkedBy`, `checkedAt`, `createdAt`
- `itemCatalog` — `flatId`, `normalizedName`, `displayName`, `defaultCategory`, `useCount`
- `chores` — `flatId`, `title`, `points`, `intervalDays`, `assignedTo?`, `lastCompletedAt`, `nextDueAt`, `createdAt`
- `choreLogs` — `flatId`, `choreId`, `completedBy`, `pointsAwarded`, `completedAt`
- `expenses` — `flatId`, `title`, `amountCents`, `paidBy`, `isSettlement`, `recurringExpenseId?`, `createdAt`
- `expenseSplits` — `expenseId`, `userId`, `shareCents`
- `recurringExpenses` — `flatId`, `title`, `amountCents`, `paidBy`, `splitConfig`, `dayOfMonth`, `nextRunAt`, `active`

---

## 4. Phased Implementation Roadmap

### Phase 0 — Project Scaffold & Tooling

- Initialize Expo (TypeScript) project with `pnpm`, Expo Router (`NativeTabs`), Uniwind, `react-native-gesture-handler`, and `react-native-reanimated`.
- Configure `oxlint` and `oxfmt` scripts (`lint`, `format`, `typecheck`).
- Configure `Vitest` and `convex-test`.
- Initialize Convex project (`convex/`) and wire `ConvexProvider` + `ConvexQueryCacheProvider`.
- Configure EAS Build profiles (`development`, `preview` for APK/TestFlight, `production`).

### Phase 1 — Auth, Flat Onboarding & Navigation Shell

- Implement Convex Auth (Email OTP / Password) and sign-in/sign-up screens.
- Implement Create Flat & Join Flat via 6-character Invite Code.
- Build the 4-tab `NativeTabs` shell: **Shopping**, **Chores**, **Finances**, **Flat** (members, invite code, Away Mode toggle, sign out).
- Enforce flat-scoped authorization helper in all Convex queries/mutations (every call verifies active membership).

### Phase 2 — Shopping List & Offline Supermarket Cache

- Build `shoppingItems` & `itemCatalog` Convex queries/mutations with optimistic updates.
- Implement single shared list grouped/filtered by category/store tag, quick-add with catalog autocomplete, and optional quantity/note.
- Add MMKV-backed offline mirror & check-off queue so shopping works seamlessly in low-signal supermarkets and reconciles on reconnect.
- Implement **"Checkout to Expense"** handoff (archives checked items and routes to pre-filled Add Expense screen).

### Phase 3 — Chores, Points & Fairness Balance

- Implement pure domain functions in `src/domain/chores/` with Vitest unit tests:
  - Fairness balance calculation across active members
  - Away Mode & new-member point baselining
  - Next-due timestamp calculation
- Build `chores` & `choreLogs` Convex queries/mutations (create, edit, claim/complete, undo recent completion, toggle Away Mode).
- Build Chores tab UI: due/overdue list, one-tap complete with gesture/haptics, fairness balance header, and completion history.

### Phase 4 — Shared Finances, Debt Simplification & Recurring Bills

- Implement pure domain functions in `src/domain/finances/` with Vitest unit tests:
  - Integer-cents equal split (with deterministic remainder distribution) and custom exact-amount split validation
  - Net balance computation from ledger entries
  - Greedy debt simplification (minimum transfers)
- Build `expenses`, `expenseSplits`, and `recurringExpenses` Convex queries/mutations.
- Build Finances tab UI: net balance summary, simplified "who owes whom" cards with one-tap **Settle Up**, Add Expense modal (supporting Shopping List pre-fill), expense feed, and Recurring Expenses manager.
- Add idempotent Convex cron job to materialize due `recurringExpenses`.

### Phase 5 — Push Notifications & Distribution Polish

- Register Expo Push tokens on login/device start and store per-device in Convex; prune `DeviceNotRegistered` tokens on receipt checks.
- Add Convex scheduled actions & daily cron for:
  - Overdue chore reminders (skipping members in Away Mode)
  - Manual chore **Nudge** button
  - New expense & settlement alerts
- Cut first EAS Development/Preview builds for TestFlight (iOS) and direct APK (Android) and test end-to-end with roommates.

---

## 5. Verification Strategy

- **Unit tests (`Vitest`):** 100% coverage of `src/domain/finances/` (remainder cents, uneven splits, multi-person debt simplification, settlements) and `src/domain/chores/` (fairness math, away-mode baselining, due dates).
- **Backend tests (`convex-test`):** Flat membership authorization guards, invite-code joining, checkout-to-expense atomicity, and idempotent recurring-expense cron runs.
- **Static checks:** `pnpm lint` (`oxlint`), `pnpm format:check` (`oxfmt`), and `pnpm typecheck` (`tsc --noEmit`).
- **Device verification:** Test offline shopping check-offs in Airplane Mode, native tab transitions (including iOS Liquid Glass), and live push notifications on physical iOS and Android devices via EAS builds.

---

## 6. Deferred to v2

- Pinboard / Flat Info (WiFi password, landlord contacts, polls)
- Shared Calendar (guests, trash pickup, flat events)
- Receipt photo attachments (Convex file storage)
- Multi-currency support (e.g., group trips)
- Separate web app (`apps/web` via Turborepo promotion)
