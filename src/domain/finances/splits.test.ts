import { describe, expect, it } from 'vitest';

import {
  buildPaypalMeUrl,
  computeNetBalancesCents,
  computeNextMonthlyRunAt,
  computePairwiseDebts,
  evaluateAmountExpressionToCents,
  formatDayOfMonth,
  formatExpensesCsv,
  getUserExpenseImpact,
  inferExpenseCategory,
  isValidIban,
  parseIsoDateInput,
  simplifyDebts,
  splitByPercentCents,
  splitBySharesCents,
  splitEqualCents,
  validateCustomSplits,
} from './splits';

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

describe('splitBySharesCents & splitByPercentCents', () => {
  it('allocates proportional shares with Hamilton remainder and ignores zero weights', () => {
    // 1000¢ split 2:1:0 -> Alice 667¢, Bob 333¢, Charlie excluded
    const result = splitBySharesCents(1000, [
      { userId: 'alice', weight: 2 },
      { userId: 'bob', weight: 1 },
      { userId: 'charlie', weight: 0 },
    ]);
    expect(result).toEqual([
      { userId: 'alice', shareCents: 667 },
      { userId: 'bob', shareCents: 333 },
    ]);
    expect(result.reduce((acc, s) => acc + s.shareCents, 0)).toBe(1000);
  });

  it('allocates percentages summing to 100% and rejects invalid totals', () => {
    const result = splitByPercentCents(5000, [
      { userId: 'alice', weight: 60 },
      { userId: 'bob', weight: 40 },
    ]);
    expect(result).toEqual([
      { userId: 'alice', shareCents: 3000 },
      { userId: 'bob', shareCents: 2000 },
    ]);

    expect(() =>
      splitByPercentCents(5000, [
        { userId: 'alice', weight: 60 },
        { userId: 'bob', weight: 30 },
      ]),
    ).toThrow();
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

describe('computeNetBalancesCents, simplifyDebts & computePairwiseDebts', () => {
  it('reduces multi-person balances to minimal transfers with exact-match pass', () => {
    // Exact-match pass pairs bob (-1000) -> dave (+1000) and charlie (-1500) -> alice (+1500) = 2 transfers
    const transfers = simplifyDebts({
      alice: 1500,
      dave: 1000,
      charlie: -1500,
      bob: -1000,
    });
    expect(transfers).toEqual([
      { fromUserId: 'charlie', toUserId: 'alice', amountCents: 1500 },
      { fromUserId: 'bob', toUserId: 'dave', amountCents: 1000 },
    ]);
  });

  it('distinguishes simplified debts vs direct pairwise debts on a 3-person chain', () => {
    // Alice pays €10 for Bob; Bob pays €10 for Charlie
    // Direct pairwise: Bob owes Alice €10, Charlie owes Bob €10 (2 transfers)
    // Simplified: Charlie owes Alice €10 (1 transfer!)
    const ledger = [
      { paidBy: 'alice', amountCents: 1000, splits: [{ userId: 'bob', shareCents: 1000 }] },
      { paidBy: 'bob', amountCents: 1000, splits: [{ userId: 'charlie', shareCents: 1000 }] },
    ];

    const pairwise = computePairwiseDebts(ledger);
    expect(pairwise).toEqual([
      { fromUserId: 'bob', toUserId: 'alice', amountCents: 1000 },
      { fromUserId: 'charlie', toUserId: 'bob', amountCents: 1000 },
    ]);

    const balances = computeNetBalancesCents(['alice', 'bob', 'charlie'], ledger);
    expect(simplifyDebts(balances)).toEqual([
      { fromUserId: 'charlie', toUserId: 'alice', amountCents: 1000 },
    ]);
  });

  it('computes Splitwise-style lent / owe / uninvolved row impact', () => {
    const expense = {
      paidBy: 'alice',
      amountCents: 3000,
      splits: [
        { userId: 'alice', shareCents: 1500 },
        { userId: 'bob', shareCents: 1500 },
      ],
    };
    expect(getUserExpenseImpact(expense, 'alice')).toEqual({ kind: 'lent', amountCents: 1500 });
    expect(getUserExpenseImpact(expense, 'bob')).toEqual({ kind: 'owe', amountCents: 1500 });
    expect(getUserExpenseImpact(expense, 'clara')).toEqual({ kind: 'uninvolved', amountCents: 0 });
  });
});

describe('date & recurring helpers', () => {
  it('picks this month when dayOfMonth is still ahead, and next month otherwise', () => {
    const jan10 = Date.UTC(2026, 0, 10, 12, 0);
    expect(computeNextMonthlyRunAt(15, jan10)).toBe(Date.UTC(2026, 0, 15, 6, 0));
    expect(computeNextMonthlyRunAt(10, jan10)).toBe(Date.UTC(2026, 1, 10, 6, 0));

    const dec20 = Date.UTC(2026, 11, 20, 12, 0);
    expect(computeNextMonthlyRunAt(1, dec20)).toBe(Date.UTC(2027, 0, 1, 6, 0));
  });

  it('formats ordinals and parses ISO dates cleanly', () => {
    expect(formatDayOfMonth(1)).toBe('1st');
    expect(formatDayOfMonth(2)).toBe('2nd');
    expect(formatDayOfMonth(3)).toBe('3rd');
    expect(formatDayOfMonth(15)).toBe('15th');
    expect(parseIsoDateInput('2026-02-28')).not.toBeNull();
    expect(parseIsoDateInput('2026-02-30')).toBeNull();
    expect(parseIsoDateInput('invalid')).toBeNull();
  });

  it('evaluates inline arithmetic expressions into exact integer cents and builds PayPal URLs', () => {
    expect(evaluateAmountExpressionToCents('42.30 - 6.50')).toBe(3580);
    expect(evaluateAmountExpressionToCents('12,50 + 4,99')).toBe(1749);
    expect(evaluateAmountExpressionToCents('3 * 4.50')).toBe(1350);
    expect(evaluateAmountExpressionToCents('(20 + 5) / 2')).toBe(1250);
    expect(evaluateAmountExpressionToCents('10 - 15')).toBeNull();
    expect(evaluateAmountExpressionToCents('10 / 0')).toBeNull();
    expect(evaluateAmountExpressionToCents('abc')).toBeNull();

    expect(buildPaypalMeUrl('@fynn', 2450, 'EUR')).toBe('https://paypal.me/fynn/24.50EUR');
  });

  it('formats RFC 4180 CSV ledger rows with escaping and foreign currency info', () => {
    const csv = formatExpensesCsv(
      [
        {
          expenseDate: Date.UTC(2026, 3, 12, 10, 0),
          title: 'REWE, "Bio" Groceries',
          category: 'groceries',
          paidByName: 'Alice',
          amountCents: 2540,
          originalAmountCents: 2400,
          originalCurrency: 'CHF',
          isSettlement: false,
          note: 'Milk & bread',
          splits: [
            { name: 'Alice', shareCents: 1270 },
            { name: 'Bob', shareCents: 1270 },
          ],
        },
      ],
      'EUR',
    );
    const lines = csv.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Amount (EUR)');
    expect(lines[1]).toContain('"REWE, ""Bio"" Groceries"');
    expect(lines[1]).toContain('25.40,24.00,CHF');
  });

  it('infers expense categories from bilingual EN/DE titles without false positives', () => {
    expect(inferExpenseCategory('REWE Wocheneinkauf')).toBe('groceries');
    expect(inferExpenseCategory('Aldi groceries')).toBe('groceries');
    expect(inferExpenseCategory('April Kaltmiete')).toBe('rent');
    expect(inferExpenseCategory('Vodafone Internet')).toBe('utilities');
    expect(inferExpenseCategory('Vattenfall Strom')).toBe('utilities');
    expect(inferExpenseCategory('dm Klopapier & Putzmittel')).toBe('household');
    expect(inferExpenseCategory('IKEA lamp')).toBe('household');
    expect(inferExpenseCategory('Lieferando Pizza')).toBe('dining');
    expect(inferExpenseCategory('Döner')).toBe('dining');
    // Word boundaries prevent substring false positives like "admin" matching "dm"
    expect(inferExpenseCategory('Admin fee')).toBeUndefined();
    expect(inferExpenseCategory('Birthday gift')).toBeUndefined();
    expect(inferExpenseCategory('')).toBeUndefined();
  });

  it('validates IBANs using the ISO 13616 MOD-97 checksum', () => {
    expect(isValidIban('DE89 3704 0044 0532 0130 00')).toBe(true);
    expect(isValidIban('CH93 0076 2011 6238 5295 7')).toBe(true);
    // Single-digit typo fails MOD-97 checksum
    expect(isValidIban('DE89 3704 0044 0532 0130 01')).toBe(false);
    expect(isValidIban('DE00 3704 0044 0532 0130 00')).toBe(false);
    expect(isValidIban('not-an-iban')).toBe(false);
  });
});
