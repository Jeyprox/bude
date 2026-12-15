export interface PriceObservationView {
  id: string;
  catalogItemId: string;
  priceCents: number;
  store?: string;
  quantity?: string;
  expenseId?: string;
  recordedAt: number;
}

export interface StorePriceSummary {
  store: string | undefined;
  latestPriceCents: number;
  latestRecordedAt: number;
  previousPriceCents?: number;
  observationCount: number;
  deltaVsCheapestCents: number;
  isCheapest: boolean;
}

const COUNT_MULTIPLIER_RE = /^(?:[x×]\s*(\d+)|(\d+)\s*(?:[x×]|pcs?|pieces?|stk|stück|stueck)?)$/i;

/**
 * Parses count-style quantity strings ("2", "2x", "x2", "3×", "3 pcs", "4 Stk")
 * into a positive integer multiplier. Weight/volume/container strings ("500g",
 * "2L", "1 pack") return 1 so unit price history is never skewed.
 */
export function parseQuantityMultiplier(quantity: string | undefined): number {
  if (!quantity) {
    return 1;
  }
  const trimmed = quantity.trim();
  if (trimmed.length === 0) {
    return 1;
  }
  const match = COUNT_MULTIPLIER_RE.exec(trimmed);
  if (!match) {
    return 1;
  }
  const rawNum = match[1] ?? match[2];
  if (!rawNum) {
    return 1;
  }
  const parsed = Number.parseInt(rawNum, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }
  return Math.min(parsed, 999);
}

export function computeLineTotalCents(unitPriceCents: number, quantity?: string): number {
  const safeUnit = Math.max(0, Math.round(unitPriceCents));
  return safeUnit * parseQuantityMultiplier(quantity);
}

export function computeEstimatedCartTotalCents(
  items: readonly { unitPriceCents?: number; quantity?: string }[],
): { totalCents: number; pricedCount: number; totalCount: number } {
  let totalCents = 0;
  let pricedCount = 0;
  for (const item of items) {
    if (typeof item.unitPriceCents === 'number' && item.unitPriceCents > 0) {
      totalCents += computeLineTotalCents(item.unitPriceCents, item.quantity);
      pricedCount += 1;
    }
  }
  return {
    totalCents,
    pricedCount,
    totalCount: items.length,
  };
}

export function formatCentsForInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

/**
 * Groups price observations by store (case-insensitive), finds the latest and
 * previous observation per store, and sorts cheapest -> most expensive.
 */
export function summarizeStorePrices(
  observations: readonly PriceObservationView[],
): StorePriceSummary[] {
  if (observations.length === 0) {
    return [];
  }

  const sortedDesc = [...observations].sort((a, b) => b.recordedAt - a.recordedAt);
  const byStore = new Map<
    string,
    {
      displayStore: string | undefined;
      latestPriceCents: number;
      latestRecordedAt: number;
      previousPriceCents?: number;
      observationCount: number;
    }
  >();

  for (const obs of sortedDesc) {
    const trimmedStore = obs.store?.trim();
    const key = trimmedStore ? trimmedStore.toLowerCase() : '__unspecified__';
    const existing = byStore.get(key);
    if (!existing) {
      byStore.set(key, {
        displayStore: trimmedStore || undefined,
        latestPriceCents: obs.priceCents,
        latestRecordedAt: obs.recordedAt,
        observationCount: 1,
      });
    } else {
      if (existing.previousPriceCents === undefined) {
        existing.previousPriceCents = obs.priceCents;
      }
      existing.observationCount += 1;
    }
  }

  const entries = Array.from(byStore.values()).sort((a, b) => {
    if (a.latestPriceCents !== b.latestPriceCents) {
      return a.latestPriceCents - b.latestPriceCents;
    }
    return b.latestRecordedAt - a.latestRecordedAt;
  });

  const cheapestCents = entries[0]?.latestPriceCents ?? 0;

  return entries.map((entry) => ({
    store: entry.displayStore,
    latestPriceCents: entry.latestPriceCents,
    latestRecordedAt: entry.latestRecordedAt,
    previousPriceCents: entry.previousPriceCents,
    observationCount: entry.observationCount,
    deltaVsCheapestCents: entry.latestPriceCents - cheapestCents,
    isCheapest: entries.length > 1 && entry.latestPriceCents === cheapestCents,
  }));
}

/**
 * Returns the percentage change between the latest observation and the
 * immediately preceding observation (rounded to nearest integer), or null if
 * fewer than 2 observations exist.
 */
export function computePriceTrendPercent(
  observations: readonly Pick<PriceObservationView, 'priceCents' | 'recordedAt'>[],
): number | null {
  if (observations.length < 2) {
    return null;
  }
  const sortedDesc = [...observations].sort((a, b) => b.recordedAt - a.recordedAt);
  const latest = sortedDesc[0];
  const previous = sortedDesc[1];
  if (!latest || !previous || previous.priceCents <= 0) {
    return null;
  }
  return Math.round(((latest.priceCents - previous.priceCents) / previous.priceCents) * 100);
}
