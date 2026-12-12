# ADR 0002: Reactive Backend with Convex & Pragmatic Offline Strategy

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Flat management apps are inherently collaborative and real-time: multiple roommates check off shopping items, claim chores, and log expenses concurrently. At the same time, supermarkets (especially basement stores) frequently have poor or zero cellular reception.

We also evaluated whether to layer **TanStack Query** (`@convex-dev/react-query`) or **tRPC** on top of Convex.

## Decision

1. **Backend & Database:** Use **Convex Cloud** (free tier) as the sole backend, database, scheduler (crons/actions), and real-time sync layer.
2. **Client Data Layer:** Use plain **`convex/react`** (`useQuery`, `useMutation`) paired with **`convex-helpers/react/cache`** for keeping query subscriptions warm across tab switches.
   - **No tRPC:** Convex already provides end-to-end typed RPC (`api.*`), runtime schema validators (`v.*`), and WebSocket reactivity. Adding tRPC would introduce a redundant hop and break live reactivity.
   - **No TanStack Query:** Plain `convex/react` is lighter, avoids an extra abstraction layer, and supports native `withOptimisticUpdate` cleanly.
3. **Offline Strategy:** Rely on Convex's built-in optimistic updates and WebSocket reconnect queue for brief drops, plus a **lightweight local cache (MMKV)** specifically for the **Shopping List** so roommates can view and check off items offline in a supermarket and reconcile upon reconnect.

## Alternatives Considered

- **True Local-First Sync Engine (InstantDB, PowerSync + Supabase):** Full offline read/write across cold restarts for every table, but adds schema/sync complexity not needed for chores or finances.
- **tRPC + Postgres/Supabase + TanStack Query:** Familiar SQL stack, but requires manual real-time plumbing and more boilerplate than Convex.

## Consequences

- **Positive:** Zero-boilerplate reactivity, built-in cron jobs for recurring chores/expenses, end-to-end TypeScript safety, and pragmatic supermarket offline support.
- **Negative:** Chores and finances require connectivity to load on a cold app start; shopping list local cache requires explicit merge/reconciliation logic for offline check-offs.
