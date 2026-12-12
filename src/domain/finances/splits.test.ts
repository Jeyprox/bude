import { describe, expect, it } from 'vitest';

import { simplifyDebts, splitEqualCents, validateCustomSplits } from './splits';

describe('splitEqualCents', () => {
  it('distributes remainder cents deterministically in sorted userId order', () => {
    const result = splitEqualCents(1000, ['charlie', 'alice', 'bob']);
    expect(result).toEqual([
      { userId: 'alice', shareCents: 334 },
      { userId: 'bob', shareCents: 333 },
      { userId: 'charlie', shareCents: 333 },
    ]);
    expect(result.reduce((acc, s) => acc + s.shareCents, 0)).toBe(1000);
  });

  it('throws on non-integer or empty participants', () => {
    expect(() => splitEqualCents(10.5, ['alice'])).toThrow();
    expect(() => splitEqualCents(100, [])).toThrow();
  });
});

describe('validateCustomSplits', () => {
  it('accepts exact sums and rejects mismatches', () => {
    expect(
      validateCustomSplits(500, [
        { userId: 'alice', shareCents: 300 },
        { userId: 'bob', shareCents: 200 },
      ]),
    ).toBe(true);

    expect(
      validateCustomSplits(500, [
        { userId: 'alice', shareCents: 300 },
        { userId: 'bob', shareCents: 199 },
      ]),
    ).toBe(false);
  });
});

describe('simplifyDebts', () => {
  it('reduces multi-person balances to minimal transfers', () => {
    const transfers = simplifyDebts({
      alice: 1500,
      bob: -500,
      charlie: -1000,
    });
    expect(transfers).toEqual([
      { fromUserId: 'charlie', toUserId: 'alice', amountCents: 1000 },
      { fromUserId: 'bob', toUserId: 'alice', amountCents: 500 },
    ]);
  });

  it('returns empty transfers when already settled', () => {
    expect(simplifyDebts({ alice: 0, bob: 0 })).toEqual([]);
  });
});
