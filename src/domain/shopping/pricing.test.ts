import { describe, expect, it } from 'vitest';

import {
  computeEstimatedCartTotalCents,
  computeLineTotalCents,
  computePriceTrendPercent,
  formatCentsForInput,
  parseQuantityMultiplier,
  summarizeStorePrices,
} from './pricing';

describe('parseQuantityMultiplier', () => {
  it('parses count-style quantities', () => {
    expect(parseQuantityMultiplier('2')).toBe(2);
    expect(parseQuantityMultiplier('3x')).toBe(3);
    expect(parseQuantityMultiplier('4×')).toBe(4);
    expect(parseQuantityMultiplier('x5')).toBe(5);
    expect(parseQuantityMultiplier('2 pcs')).toBe(2);
    expect(parseQuantityMultiplier('6 Stk')).toBe(6);
    expect(parseQuantityMultiplier('3 Stück')).toBe(3);
  });

  it('returns 1 for weights, volumes, containers, or empty strings', () => {
    expect(parseQuantityMultiplier(undefined)).toBe(1);
    expect(parseQuantityMultiplier('')).toBe(1);
    expect(parseQuantityMultiplier('500g')).toBe(1);
    expect(parseQuantityMultiplier('2L')).toBe(1);
    expect(parseQuantityMultiplier('1.5kg')).toBe(1);
    expect(parseQuantityMultiplier('2 Rollen')).toBe(1);
    expect(parseQuantityMultiplier('1 pack')).toBe(1);
  });
});

describe('computeLineTotalCents & computeEstimatedCartTotalCents', () => {
  it('multiplies unit price by count quantity', () => {
    expect(computeLineTotalCents(179, '2x')).toBe(358);
    expect(computeLineTotalCents(179, '500g')).toBe(179);
  });

  it('sums only priced items and tracks counts', () => {
    const result = computeEstimatedCartTotalCents([
      { unitPriceCents: 179, quantity: '2' },
      { unitPriceCents: undefined, quantity: '1' },
      { unitPriceCents: 249, quantity: '500g' },
    ]);
    expect(result).toEqual({
      totalCents: 607,
      pricedCount: 2,
      totalCount: 3,
    });
  });

  it('formats cents for numeric input', () => {
    expect(formatCentsForInput(179)).toBe('1.79');
    expect(formatCentsForInput(500)).toBe('5.00');
  });
});

describe('summarizeStorePrices', () => {
  it('groups by store case-insensitively, sorts cheapest first, and marks cheapest', () => {
    const summary = summarizeStorePrices([
      { id: '1', catalogItemId: 'c1', priceCents: 199, store: 'Rewe', recordedAt: 100 },
      { id: '2', catalogItemId: 'c1', priceCents: 219, store: 'rewe', recordedAt: 200 },
      { id: '3', catalogItemId: 'c1', priceCents: 149, store: 'Aldi', recordedAt: 150 },
    ]);

    expect(summary).toHaveLength(2);
    expect(summary[0]).toMatchObject({
      store: 'Aldi',
      latestPriceCents: 149,
      isCheapest: true,
      deltaVsCheapestCents: 0,
      observationCount: 1,
    });
    expect(summary[1]).toMatchObject({
      store: 'rewe',
      latestPriceCents: 219,
      previousPriceCents: 199,
      isCheapest: false,
      deltaVsCheapestCents: 70,
      observationCount: 2,
    });
  });
});

describe('computePriceTrendPercent', () => {
  it('computes percentage delta between latest two observations', () => {
    expect(computePriceTrendPercent([])).toBeNull();
    expect(computePriceTrendPercent([{ priceCents: 100, recordedAt: 1 }])).toBeNull();
    expect(
      computePriceTrendPercent([
        { priceCents: 100, recordedAt: 1 },
        { priceCents: 110, recordedAt: 2 },
      ]),
    ).toBe(10);
    expect(
      computePriceTrendPercent([
        { priceCents: 200, recordedAt: 1 },
        { priceCents: 180, recordedAt: 2 },
      ]),
    ).toBe(-10);
  });
});
