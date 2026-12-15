# ADR 0008: Shopping Item Price Memory, Store Comparison & Price History

- **Status:** Accepted
- **Date:** 2026-12-15

## Context

`bude` already remembers previously added shopping items per flat in `itemCatalog` (`normalizedName`, `displayName`, `defaultCategory`, `defaultStore`, `useCount`) for fast autocomplete, and supports one-tap **Checkout to Expense** for checked items. However, checkout currently accepts only a single lump-sum total, so the app cannot estimate cart totals, remember what recurring groceries cost, or help roommates compare prices across stores over time.

At the same time, grocery shopping is a high-frequency, low-patience workflow: forcing users to enter prices on every item or cluttering the main shopping list would ruin the experience.

## Decision

### 1. Optional, Out-of-the-Way Price Entry

- Prices are **never mandatory**.
- Users can optionally enter a **Unit Price** either:
  1. Directly on a `Shopping Item` (in the item edit/detail sheet), and/or
  2. In an optional itemized breakdown inside **Checkout to Expense**, where entering item prices auto-sums the expense total.
- One-tap lump-sum checkout remains unchanged for users who do not want to itemize.

### 2. Smart Quantity Multipliers & Unit Prices

- All stored item prices represent **Unit Prices** in integer cents in the flat's base currency (`flat.currency`, consistent with ADR 0007).
- A pure domain helper (`src/domain/shopping/`) parses count-style `quantity` strings (e.g., `2`, `2x`, `x2`, `3 pcs`) into a numeric multiplier so line totals compute accurately (`2 × €1.79 = €3.58`) without corrupting unit price history.
- Non-count quantities (e.g., `500g`, `1 pack`) use a multiplier of `1` and preserve the raw `quantity` string alongside the price observation for human context. Normalized price-per-standard-unit (`€/kg`, `€/L`) is deferred past v1.

### 3. Checkout Total as Source of Truth & Confirmed-Only History

- During **Checkout to Expense**, the Expense `amountCents` is always the source of truth: it auto-updates from itemized prices while editing, but can be freely overridden to match the exact receipt total (e.g., for unlisted snacks, _Pfand_, or discounts).
- Only **explicitly entered or confirmed** item prices are recorded as new **Price Observations**. Unedited pre-filled estimates are never re-logged, preventing stale prices from fabricating flat price trends.

### 4. Data Model (Convex)

- **`shoppingItems`**: add optional `unitPriceCents` (integer cents) and `priceConfirmed` (boolean) to distinguish user-entered prices from catalog estimates.
- **`itemCatalog`**: add optional denormalized `lastPriceCents`, `lastPriceStore`, and `lastPriceAt` fields for fast O(1) autocomplete and shopping list rendering without N+1 queries.
- **`itemPriceHistory`** (new table): append-only log of confirmed **Price Observations** with:
  - `flatId: v.id('flats')`
  - `catalogItemId: v.id('itemCatalog')`
  - `priceCents: v.number()` (integer cents in `flat.currency`)
  - `store: v.optional(v.string())`
  - `quantity: v.optional(v.string())`
  - `expenseId: v.optional(v.id('expenses'))`
  - `recordedBy: v.id('users')`
  - `recordedAt: v.number()`
  - Indexes: `by_catalog_item` (`['catalogItemId', 'recordedAt']`) and `by_flat` (`['flatId', 'recordedAt']`).
- Deleting an erroneous observation recalculates the parent `itemCatalog` entry's `lastPrice*` fields from the most recent remaining observation.

### 5. Progressive-Disclosure UI

- **Main Shopping List:** stays clean and uncluttered — shows a subtle muted unit-price hint (`~€1.79`) on items with known prices, and displays the estimated checked total in the **In Cart** section header (e.g., `In Cart (4) · ~€12.40`) rather than crowding the floating bottom composer.
- **Autocomplete:** subtly surfaces `~price · store` when known.
- **Item Detail / Edit Sheet:** includes a compact **Price History** section with:
  - Store comparison list (sorted cheapest → most expensive, latest price per store, delta, and last-seen date).
  - Lightweight trend sparkline/line chart (with optional store filter chips when 2+ stores exist).
  - Recent observations list with delete support for typos.
- **Dedicated Catalog / Prices Screen:** reachable from the Shopping header menu, offering a searchable overview of remembered `itemCatalog` entries with latest price, trend badge, and store comparison.

## Alternatives Considered

- **Overwriting a single `lastPriceCents` field on `itemCatalog`:** Simpler schema, but loses price development over time and cannot compare stores.
- **Treating entered prices as line-item totals without quantity parsing:** Causes bulk purchases (`2x Milk`) to appear as 2× price spikes in history.
- **Price-per-kg / Price-per-L normalization in v1:** Adds unit-conversion complexity and UX friction; better added later once real usage validates demand.

## Consequences

- **Positive:** The app feels "smart" with zero mandatory overhead; roommates get automatic cart estimates, historical price trends, and per-store comparisons while keeping the core shopping list fast and clean.
- **Negative:** One additional Convex table (`itemPriceHistory`) and minor denormalization maintenance on `itemCatalog` when observations are added or deleted.
