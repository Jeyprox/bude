import { normalizeMatchText } from '../shopping/aisles';

export const EXPENSE_CATEGORIES = [
  { id: 'groceries', label: 'Groceries' },
  { id: 'rent', label: 'Rent' },
  { id: 'utilities', label: 'Utilities' },
  { id: 'household', label: 'Household' },
  { id: 'dining', label: 'Dining' },
  { id: 'other', label: 'Other' },
] as const;

export type ExpenseCategoryId = (typeof EXPENSE_CATEGORIES)[number]['id'];
export type FinanceSplitType = 'equal' | 'custom' | 'shares' | 'percent';

export interface SplitAllocation {
  userId: string;
  shareCents: number;
}

export interface WeightedSplitInput {
  userId: string;
  weight: number;
}

export interface SettlementTransfer {
  fromUserId: string;
  toUserId: string;
  amountCents: number;
}

export interface LedgerExpenseEntry {
  paidBy: string;
  amountCents: number;
  splits: readonly SplitAllocation[];
}

export interface UserExpenseImpact {
  kind: 'lent' | 'owe' | 'settled' | 'uninvolved';
  amountCents: number;
}

/**
 * Splits an integer cent amount evenly across participants, distributing
 * remainder cents deterministically (1 cent each to the first N participants
 * in sorted userId order) so shares always sum exactly to `amountCents`.
 */
export function splitEqualCents(
  amountCents: number,
  participantIds: readonly string[],
): SplitAllocation[] {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new Error('amountCents must be a non-negative integer');
  }
  if (participantIds.length === 0) {
    throw new Error('participantIds must not be empty');
  }

  const uniqueIds = Array.from(new Set(participantIds)).sort();
  const baseShare = Math.floor(amountCents / uniqueIds.length);
  const remainder = amountCents % uniqueIds.length;

  return uniqueIds.map((userId, index) => ({
    userId,
    shareCents: baseShare + (index < remainder ? 1 : 0),
  }));
}

/**
 * Splits an integer cent amount proportionally by positive weights (shares, room m², etc.)
 * using the largest-remainder (Hamilton) method with deterministic `userId` tie-breaking.
 * Participants with weight 0 are excluded.
 */
export function splitBySharesCents(
  amountCents: number,
  weights: readonly WeightedSplitInput[],
): SplitAllocation[] {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new Error('amountCents must be a non-negative integer');
  }

  const positive = weights.filter((w) => {
    if (!Number.isFinite(w.weight) || w.weight < 0) {
      throw new Error('Weights must be non-negative finite numbers');
    }
    return w.weight > 0;
  });

  if (positive.length === 0) {
    throw new Error('At least one participant must have a positive share');
  }

  const totalWeight = positive.reduce((sum, w) => sum + w.weight, 0);
  const provisional = positive.map((entry) => {
    const exact = (amountCents * entry.weight) / totalWeight;
    const floored = Math.floor(exact);
    return {
      userId: entry.userId,
      shareCents: floored,
      fraction: exact - floored,
    };
  });

  let remaining = amountCents - provisional.reduce((sum, p) => sum + p.shareCents, 0);
  const byRemainder = [...provisional].sort((a, b) => {
    if (Math.abs(b.fraction - a.fraction) > 1e-12) {
      return b.fraction - a.fraction;
    }
    return a.userId.localeCompare(b.userId);
  });

  for (let i = 0; i < remaining; i += 1) {
    const target = byRemainder[i % byRemainder.length];
    if (target) {
      target.shareCents += 1;
    }
  }

  return provisional
    .sort((a, b) => a.userId.localeCompare(b.userId))
    .map(({ userId, shareCents }) => ({ userId, shareCents }));
}

/**
 * Splits an integer cent amount by percentages summing to 100% (within 0.01% tolerance).
 */
export function splitByPercentCents(
  amountCents: number,
  percentages: readonly WeightedSplitInput[],
): SplitAllocation[] {
  let totalPercent = 0;
  for (const entry of percentages) {
    if (!Number.isFinite(entry.weight) || entry.weight < 0) {
      throw new Error('Percentages must be non-negative finite numbers');
    }
    totalPercent += entry.weight;
  }
  if (Math.abs(totalPercent - 100) > 0.01) {
    throw new Error('Percentages must add up to 100%');
  }
  return splitBySharesCents(amountCents, percentages);
}

/**
 * Validates that custom shares are non-negative integers summing exactly to `amountCents`.
 */
export function validateCustomSplits(
  amountCents: number,
  splits: readonly SplitAllocation[],
): boolean {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    return false;
  }
  let sum = 0;
  for (const split of splits) {
    if (!Number.isInteger(split.shareCents) || split.shareCents < 0) {
      return false;
    }
    sum += split.shareCents;
  }
  return sum === amountCents;
}

/**
 * Computes each member's net balance in integer cents from a ledger of
 * expenses and settlements. Positive = owed money by the flat; negative = owes.
 */
export function computeNetBalancesCents(
  memberIds: readonly string[],
  expenses: readonly LedgerExpenseEntry[],
): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const memberId of memberIds) {
    balances[memberId] = 0;
  }

  for (const expense of expenses) {
    balances[expense.paidBy] = (balances[expense.paidBy] ?? 0) + expense.amountCents;
    for (const split of expense.splits) {
      balances[split.userId] = (balances[split.userId] ?? 0) - split.shareCents;
    }
  }

  return balances;
}

/**
 * Smart debt simplification over net balances (in integer cents):
 * 1. Exact-match pass: pairs any debtor and creditor with identical amounts first
 *    (reduces transfer count in 4+ person flats when subsets cancel cleanly).
 * 2. Deterministic greedy pass: matches largest remaining debtor to largest creditor.
 */
export function simplifyDebts(
  netBalancesCents: Readonly<Record<string, number>>,
): SettlementTransfer[] {
  const creditors: { userId: string; amount: number }[] = [];
  const debtors: { userId: string; amount: number }[] = [];

  for (const [userId, balance] of Object.entries(netBalancesCents)) {
    if (!Number.isInteger(balance)) {
      throw new Error(`Balance for ${userId} must be an integer number of cents`);
    }
    if (balance > 0) {
      creditors.push({ userId, amount: balance });
    } else if (balance < 0) {
      debtors.push({ userId, amount: -balance });
    }
  }

  creditors.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));
  debtors.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));

  const transfers: SettlementTransfer[] = [];

  // Pass 1: exact-amount pairs
  for (const debtor of debtors) {
    if (debtor.amount === 0) continue;
    const exactCreditor = creditors.find((c) => c.amount === debtor.amount);
    if (exactCreditor) {
      transfers.push({
        fromUserId: debtor.userId,
        toUserId: exactCreditor.userId,
        amountCents: debtor.amount,
      });
      exactCreditor.amount = 0;
      debtor.amount = 0;
    }
  }

  // Pass 2: greedy matching on remaining balances
  const remainingCreditors = creditors.filter((c) => c.amount > 0);
  const remainingDebtors = debtors.filter((d) => d.amount > 0);

  let creditorIdx = 0;
  let debtorIdx = 0;

  while (creditorIdx < remainingCreditors.length && debtorIdx < remainingDebtors.length) {
    const creditor = remainingCreditors[creditorIdx];
    const debtor = remainingDebtors[debtorIdx];
    if (!creditor || !debtor) {
      break;
    }

    const transferAmount = Math.min(creditor.amount, debtor.amount);
    if (transferAmount > 0) {
      transfers.push({
        fromUserId: debtor.userId,
        toUserId: creditor.userId,
        amountCents: transferAmount,
      });
    }

    creditor.amount -= transferAmount;
    debtor.amount -= transferAmount;

    if (creditor.amount === 0) creditorIdx += 1;
    if (debtor.amount === 0) debtorIdx += 1;
  }

  return transfers;
}

/**
 * Computes direct pairwise net debts between each unordered roommate pair `{A, B}`
 * without 3rd-party circular debt cancellation.
 */
export function computePairwiseDebts(
  expenses: readonly LedgerExpenseEntry[],
): SettlementTransfer[] {
  // Keyed as "lowId|highId": positive means highId owes lowId; negative means lowId owes highId
  const pairNet = new Map<string, { lowId: string; highId: string; netLowReceives: number }>();

  for (const expense of expenses) {
    for (const split of expense.splits) {
      if (split.userId === expense.paidBy || split.shareCents <= 0) {
        continue;
      }
      // split.userId owes expense.paidBy split.shareCents
      const [lowId, highId] =
        expense.paidBy.localeCompare(split.userId) < 0
          ? [expense.paidBy, split.userId]
          : [split.userId, expense.paidBy];
      const key = `${lowId}|${highId}`;
      const delta = expense.paidBy === lowId ? split.shareCents : -split.shareCents;
      const existing = pairNet.get(key);
      if (existing) {
        existing.netLowReceives += delta;
      } else {
        pairNet.set(key, { lowId, highId, netLowReceives: delta });
      }
    }
  }

  const transfers: SettlementTransfer[] = [];
  for (const entry of pairNet.values()) {
    if (entry.netLowReceives > 0) {
      transfers.push({
        fromUserId: entry.highId,
        toUserId: entry.lowId,
        amountCents: entry.netLowReceives,
      });
    } else if (entry.netLowReceives < 0) {
      transfers.push({
        fromUserId: entry.lowId,
        toUserId: entry.highId,
        amountCents: -entry.netLowReceives,
      });
    }
  }

  return transfers.sort(
    (a, b) =>
      b.amountCents - a.amountCents ||
      a.fromUserId.localeCompare(b.fromUserId) ||
      a.toUserId.localeCompare(b.toUserId),
  );
}

/**
 * Computes the Splitwise-style per-row impact for `userId` on a single expense:
 * - If user paid: lent = amountCents - user's own share
 * - If user didn't pay but has a split > 0: owe = user's share
 * - Otherwise: uninvolved
 */
export function getUserExpenseImpact(
  expense: LedgerExpenseEntry,
  userId: string,
): UserExpenseImpact {
  const userShare = expense.splits.find((s) => s.userId === userId)?.shareCents ?? 0;
  if (expense.paidBy === userId) {
    const lent = expense.amountCents - userShare;
    return lent > 0 ? { kind: 'lent', amountCents: lent } : { kind: 'settled', amountCents: 0 };
  }
  if (userShare > 0) {
    return { kind: 'owe', amountCents: userShare };
  }
  return { kind: 'uninvolved', amountCents: 0 };
}

/**
 * Computes the next UTC timestamp at 06:00 for a monthly recurring bill on `dayOfMonth` (1..28).
 * If this month's occurrence is already at or before `nowMs`, advances to next month.
 */
export function computeNextMonthlyRunAt(dayOfMonth: number, nowMs: number): number {
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 28) {
    throw new Error('dayOfMonth must be an integer between 1 and 28');
  }
  const now = new Date(nowMs);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();

  const candidate = Date.UTC(year, month, dayOfMonth, 6, 0, 0, 0);
  if (candidate > nowMs) {
    return candidate;
  }
  return Date.UTC(year, month + 1, dayOfMonth, 6, 0, 0, 0);
}

export function formatDayOfMonth(day: number, locale?: string): string {
  if (locale?.toLowerCase().startsWith('de')) {
    return `${day}.`;
  }
  if (day === 1 || day === 21) return `${day}st`;
  if (day === 2 || day === 22) return `${day}nd`;
  if (day === 3 || day === 23) return `${day}rd`;
  return `${day}th`;
}

const SHORT_MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const SHORT_MONTHS_DE = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
] as const;

export function formatShortDate(timestampMs: number, nowMs: number, locale?: string): string {
  const isGerman = locale?.toLowerCase().startsWith('de') ?? false;
  const d = new Date(timestampMs);
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / (24 * 60 * 60 * 1000));

  if (diffDays === 0) return isGerman ? 'Heute' : 'Today';
  if (diffDays === 1) return isGerman ? 'Gestern' : 'Yesterday';
  if (isGerman) {
    return `${d.getDate()}. ${SHORT_MONTHS_DE[d.getMonth()] ?? 'Jan'}`;
  }
  return `${SHORT_MONTHS_EN[d.getMonth()] ?? 'Jan'} ${d.getDate()}`;
}

export function formatIsoDateInput(timestampMs: number): string {
  const d = new Date(timestampMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function parseIsoDateInput(raw: string): number | null {
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date.getTime();
}

export function hasMathOperator(raw: string): boolean {
  return /[+\-*/×÷]/.test(raw.trim());
}

/**
 * Safely evaluates simple inline arithmetic expressions for expense amounts
 * (e.g. "42.30 - 6.50", "12,50 + 4,99", "3 * 4.50", "(20 + 5) / 2") into positive integer cents.
 * Returns null if invalid, non-finite, or <= 0.
 */
export function evaluateAmountExpressionToCents(raw: string): number | null {
  const normalized = raw
    .trim()
    .replace(/,/g, '.')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/\s+/g, '');

  if (normalized.length === 0 || normalized.length > 64) {
    return null;
  }
  if (!/^[0-9.+*/()-]+$/.test(normalized)) {
    return null;
  }

  let pos = 0;

  function parseExpression(): number | null {
    let left = parseTerm();
    if (left === null) return null;

    while (pos < normalized.length && (normalized[pos] === '+' || normalized[pos] === '-')) {
      const op = normalized[pos];
      pos += 1;
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;

    while (pos < normalized.length && (normalized[pos] === '*' || normalized[pos] === '/')) {
      const op = normalized[pos];
      pos += 1;
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (Math.abs(right) < 1e-9) return null;
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  }

  function parseFactor(): number | null {
    if (normalized[pos] === '+') {
      pos += 1;
      return parseFactor();
    }
    if (normalized[pos] === '-') {
      pos += 1;
      const inner = parseFactor();
      return inner === null ? null : -inner;
    }
    if (normalized[pos] === '(') {
      pos += 1;
      const inner = parseExpression();
      if (inner === null || normalized[pos] !== ')') return null;
      pos += 1;
      return inner;
    }

    const start = pos;
    let dotCount = 0;
    while (pos < normalized.length && (/[0-9]/.test(normalized[pos]!) || normalized[pos] === '.')) {
      if (normalized[pos] === '.') {
        dotCount += 1;
        if (dotCount > 1) return null;
      }
      pos += 1;
    }
    if (pos === start) return null;
    const token = normalized.slice(start, pos);
    if (token === '.') return null;
    const num = Number(token);
    return Number.isFinite(num) ? num : null;
  }

  const value = parseExpression();
  if (value === null || pos !== normalized.length || !Number.isFinite(value)) {
    return null;
  }

  const cents = Math.round(value * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    return null;
  }
  return cents;
}

export function buildPaypalMeUrl(handle: string, amountCents: number, currency: string): string {
  const cleanHandle = handle.trim().replace(/^@+/, '');
  const amount = (amountCents / 100).toFixed(2);
  return `https://paypal.me/${encodeURIComponent(cleanHandle)}/${amount}${encodeURIComponent(currency)}`;
}

export function formatIban(iban: string): string {
  const compact = iban.replace(/[\s-]+/g, '').toUpperCase();
  return compact.replace(/(.{4})(?=.)/g, '$1 ');
}

export function isValidIban(iban: string): boolean {
  const compact = iban.replace(/[\s-]+/g, '').toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(compact)) {
    return false;
  }
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i += 1) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      remainder = (remainder * 100 + (code - 55)) % 97;
    } else {
      return false;
    }
  }
  return remainder === 1;
}

export function formatIbanShort(iban: string): string {
  const compact = iban.replace(/[\s-]+/g, '').toUpperCase();
  if (compact.length <= 8) return formatIban(compact);
  return `${compact.slice(0, 4)} ··· ${compact.slice(-4)}`;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export interface CsvExpenseRow {
  expenseDate: number;
  title: string;
  category?: string;
  paidByName: string;
  amountCents: number;
  originalAmountCents?: number;
  originalCurrency?: string;
  isSettlement: boolean;
  note?: string;
  splits: readonly { name: string; shareCents: number }[];
}

export function formatExpensesCsv(expenses: readonly CsvExpenseRow[], currency: string): string {
  const header = [
    'Date',
    'Title',
    'Type',
    'Category',
    'Paid By',
    `Amount (${currency})`,
    'Original Amount',
    'Original Currency',
    'Splits',
    'Note',
  ];

  const rows = expenses.map((exp) => {
    const dateIso = new Date(exp.expenseDate).toISOString().slice(0, 10);
    const splitSummary = exp.splits
      .map((s) => `${s.name}: ${(s.shareCents / 100).toFixed(2)}`)
      .join('; ');
    return [
      dateIso,
      exp.title,
      exp.isSettlement ? 'Settlement' : 'Expense',
      exp.category ?? '',
      exp.paidByName,
      (exp.amountCents / 100).toFixed(2),
      exp.originalAmountCents !== undefined ? (exp.originalAmountCents / 100).toFixed(2) : '',
      exp.originalCurrency ?? '',
      splitSummary,
      exp.note ?? '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [header.join(','), ...rows].join('\n');
}

interface ExpenseCategoryRule {
  category: ExpenseCategoryId;
  words?: readonly string[];
  substrings?: readonly string[];
}

const EXPENSE_CATEGORY_RULES: readonly ExpenseCategoryRule[] = [
  {
    category: 'rent',
    words: [
      'rent',
      'miete',
      'kaltmiete',
      'warmmiete',
      'nebenkosten',
      'betriebskosten',
      'kaution',
      'deposit',
      'landlord',
      'vermieter',
      'hausverwaltung',
      'lease',
      'sublet',
      'untermiete',
    ],
    substrings: ['miete', 'nebenkosten', 'betriebskosten', 'hausverwaltung'],
  },
  {
    category: 'utilities',
    words: [
      'electricity',
      'electric',
      'power',
      'strom',
      'gas',
      'heating',
      'heizung',
      'water',
      'wasser',
      'internet',
      'wifi',
      'wlan',
      'dsl',
      'fiber',
      'glasfaser',
      'telekom',
      'vodafone',
      'o2',
      'pyur',
      'congstar',
      'rundfunk',
      'rundfunkbeitrag',
      'gez',
      'insurance',
      'versicherung',
      'hausrat',
      'haftpflicht',
      'utilities',
      'utility',
      'stadtwerke',
      'vattenfall',
      'eon',
      'enbw',
      'swm',
      'netflix',
      'spotify',
      'disney',
      'icloud',
      'streaming',
      'subscription',
      'abo',
    ],
    substrings: [
      'strom',
      'heizung',
      'internet',
      'glasfaser',
      'rundfunk',
      'versicherung',
      'stadtwerke',
    ],
  },
  {
    category: 'household',
    words: [
      'dm',
      'rossmann',
      'muller',
      'mueller',
      'budni',
      'ikea',
      'obi',
      'bauhaus',
      'hornbach',
      'toom',
      'action',
      'tedi',
      'woolworth',
      'tk maxx',
      'drogerie',
      'drugstore',
      'household',
      'haushalt',
      'cleaning',
      'putzmittel',
      'detergent',
      'waschmittel',
      'spulmittel',
      'spuelmittel',
      'dish soap',
      'dishwasher',
      'toilet paper',
      'klopapier',
      'toilettenpapier',
      'paper towels',
      'kuchenrolle',
      'kuechenrolle',
      'trash bags',
      'mullbeutel',
      'muellbeutel',
      'sponges',
      'schwamme',
      'schwaemme',
      'soap',
      'seife',
      'shampoo',
      'furniture',
      'mobel',
      'moebel',
      'lamp',
      'lampe',
      'lightbulb',
      'gluhbirne',
      'gluehbirne',
      'plants',
      'pflanzen',
      'tools',
      'werkzeug',
      'repair',
      'reparatur',
      'hardware',
      'towels',
      'handtucher',
      'handtuecher',
      'vacuum',
      'staubsauger',
      'broom',
      'besen',
    ],
    substrings: [
      'putzmittel',
      'waschmittel',
      'spulmittel',
      'spuelmittel',
      'spulmaschinentab',
      'klopapier',
      'toilettenpapier',
      'kuchenrolle',
      'kuechenrolle',
      'mullbeutel',
      'muellbeutel',
      'drogerie',
      'staubsauger',
    ],
  },
  {
    category: 'dining',
    words: [
      'dinner',
      'lunch',
      'breakfast',
      'brunch',
      'abendessen',
      'mittagessen',
      'fruhstuck',
      'fruehstueck',
      'restaurant',
      'cafe',
      'coffee',
      'kaffee',
      'bar',
      'pub',
      'kneipe',
      'club',
      'pizza',
      'pizzeria',
      'sushi',
      'burger',
      'ramen',
      'thai',
      'indian',
      'indisch',
      'kebab',
      'doner',
      'doener',
      'falafel',
      'shawarma',
      'taco',
      'tacos',
      'pasta',
      'bistro',
      'takeout',
      'takeaway',
      'delivery',
      'lieferando',
      'uber eats',
      'ubereats',
      'wolt',
      'deliveroo',
      'doordash',
      'grubhub',
      'mcdonalds',
      'kfc',
      'subway',
      'starbucks',
      'ice cream',
      'gelato',
      'cocktails',
      'aperol',
      'eating out',
      'essen gehen',
      'imbiss',
      'currywurst',
    ],
    substrings: ['restaurant', 'pizzeria', 'lieferando', 'fruhstuck', 'fruehstueck', 'abendessen'],
  },
  {
    category: 'groceries',
    words: [
      'rewe',
      'aldi',
      'lidl',
      'edeka',
      'penny',
      'netto',
      'kaufland',
      'alnatura',
      'denns',
      'biomarkt',
      'tegut',
      'globus',
      'migros',
      'coop',
      'spar',
      'billa',
      'hofer',
      'tesco',
      'sainsbury',
      'waitrose',
      'trader joe',
      'whole foods',
      'costco',
      'carrefour',
      'groceries',
      'grocery',
      'supermarket',
      'supermarkt',
      'einkauf',
      'einkaufen',
      'wocheneinkauf',
      'lebensmittel',
      'market',
      'markt',
      'bakery',
      'backerei',
      'baeckerei',
      'asia markt',
      'asiamarkt',
      'butcher',
      'metzger',
      'snacks',
      'drinks',
      'getranke',
      'getraenke',
      'beer',
      'bier',
      'wine',
      'wein',
      'milk',
      'milch',
      'bread',
      'brot',
      'fruit',
      'obst',
      'veggies',
      'gemuse',
      'gemuese',
      'spati',
      'spaeti',
    ],
    substrings: [
      'supermarkt',
      'wocheneinkauf',
      'lebensmittel',
      'biomarkt',
      'asiamarkt',
      'backerei',
    ],
  },
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Deterministically infers an expense category from a freeform title (EN/DE),
 * returning `undefined` when no rule matches so the user's picker stays clean.
 */
export function inferExpenseCategory(title: string): ExpenseCategoryId | undefined {
  const normalized = normalizeMatchText(title);
  if (!normalized) return undefined;

  for (const rule of EXPENSE_CATEGORY_RULES) {
    if (rule.words) {
      for (const word of rule.words) {
        const re = new RegExp(`(?:^|\\s|-)${escapeRegex(word)}(?:$|\\s|-)`);
        if (re.test(normalized)) {
          return rule.category;
        }
      }
    }
    if (rule.substrings) {
      for (const sub of rule.substrings) {
        if (normalized.includes(sub)) {
          return rule.category;
        }
      }
    }
  }

  return undefined;
}
