# ADR 0005: Turborepo-Ready Single Repo & Tooling (pnpm, Vitest, Oxc)

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

We may want to add a separate web application (e.g., Next.js or TanStack Start) in the future, which raised the question of starting with a Turborepo monorepo immediately versus starting with a single Expo repository. We also need a fast, reliable package manager, test runner, and linter/formatter.

## Decision

1. **Repo Structure:** Start with a **single Expo repository**, enforcing strict module boundaries:
   - `convex/` contains all backend schema, auth, crons, and functions.
   - `src/domain/` contains pure TypeScript business logic (finance splits, debt simplification, chore fairness math) with **zero React or React Native imports**.
   - This makes promoting `convex/` → `packages/backend` and `src/domain/` → `packages/shared` in a Turborepo a clean mechanical refactor if a separate web app is ever built.
2. **Package Manager:** **`pnpm`** (chosen over Bun for maximum stability with Expo Metro and EAS Build).
3. **Testing:** **`Vitest`** for pure domain unit tests and **`convex-test`** for Convex backend integration tests.
4. **Linting & Formatting:** **Oxc** (`oxlint` + `oxfmt`) exclusively (no Biome installed).

## Alternatives Considered

- **Immediate Turborepo Monorepo:** Ready for `apps/web` immediately, but adds unnecessary Metro/EAS configuration overhead before a web app is actually needed.
- **Bun as Package Manager:** Faster installs, but occasionally hits lockfile/resolution quirks with EAS Build.
- **ESLint + Prettier / Biome:** Mature defaults, but Oxc provides faster linting and formatting in a single modern toolchain.

## Consequences

- **Positive:** Fast initial setup with zero monorepo friction, clean separation of pure domain logic, fast feedback loops via Vitest + Oxc, and a low-cost migration path to Turborepo later.
- **Negative:** If a second app is added later, one refactoring PR will be needed to introduce workspace packages.
