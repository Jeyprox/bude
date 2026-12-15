import {
  STARTER_GROCERY_CATALOG,
  formatStoreTag,
  matchCategoryTag,
  normalizeMatchText,
} from './aisles';
export {
  COMMON_STORES,
  SHOPPING_CATEGORIES,
  classifyShoppingCategory,
  formatStoreTag,
} from './aisles';
export type { ShoppingCategory } from './aisles';

export interface ShoppingItemView {
  id: string;
  name: string;
  category?: string;
  store?: string;
  quantity?: string;
  note?: string;
  unitPriceCents?: number;
  priceConfirmed?: boolean;
  isChecked: boolean;
  createdAt: number;
  checkedAt?: number;
  isPendingSync?: boolean;
}

export interface CatalogEntryView {
  id: string;
  normalizedName: string;
  displayName: string;
  defaultCategory?: string;
  defaultStore?: string;
  useCount: number;
  lastPriceCents?: number;
  lastPriceStore?: string;
  lastPriceAt?: number;
}

export type PendingShoppingOp =
  | {
      kind: 'add';
      opId: string;
      tempId: string;
      name: string;
      category?: string;
      store?: string;
      quantity?: string;
      note?: string;
      isChecked: boolean;
      queuedAt: number;
    }
  | {
      kind: 'toggle';
      opId: string;
      itemId: string;
      isChecked: boolean;
      queuedAt: number;
    }
  | {
      kind: 'remove';
      opId: string;
      itemId: string;
      queuedAt: number;
    };

export interface ParsedShoppingInput {
  name: string;
  quantity?: string;
  note?: string;
  category?: string;
  store?: string;
}

const COMPACT_UNIT_RE = '(kg|g|mg|ml|cl|dl|l|oz|lbs?|stk|pcs?|x|×)';
const WORD_UNIT_RE =
  '(packs?|packung(?:en)?|pck|bottles?|flaschen?|cans?|dosen?|box(?:es)?|bags?|beutel|bunch(?:es)?|bund|rolls?|rollen?|loaves|loaf|jars?|glas|gläser|glaeser|cartons?|karton|tubs?|becher|slices?|scheiben?|pieces?|stück|stueck|kisten?|crates?)';

const LEADING_COMPACT_RE = new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*${COMPACT_UNIT_RE}\\s+(.+)$`, 'i');
const LEADING_WORD_RE = new RegExp(
  `^(\\d+(?:[.,]\\d+)?)\\s+${WORD_UNIT_RE}\\s+(?:of\\s+)?(.+)$`,
  'i',
);
const LEADING_COUNT_RE = /^(\d+)\s+([a-zA-ZäöüÄÖÜß].*)$/;
const TRAILING_COMPACT_RE = new RegExp(
  `^(.+?)\\s+(?:([x×])\\s*(\\d+)|(\\d+(?:[.,]\\d+)?)\\s*${COMPACT_UNIT_RE})$`,
  'i',
);

function formatCompactQuantity(numRaw: string, unitRaw: string): string {
  const num = numRaw.replace(',', '.');
  const lower = unitRaw.toLowerCase();
  if (lower === 'l') return `${num}L`;
  if (lower === 'x' || lower === '×') return `${num}×`;
  return `${num}${lower}`;
}

/**
 * Parses natural-language shopping input into structured fields:
 * - "2L oat milk" / "oat milk 2l" -> { name: "oat milk", quantity: "2L" }
 * - "500g pasta (whole wheat)" -> { name: "pasta", quantity: "500g", note: "whole wheat" }
 * - "6 eggs #dairy" -> { name: "eggs", quantity: "6", category: "Dairy & Eggs" }
 * - "2 Rollen Klopapier @dm" -> { name: "Klopapier", quantity: "2 Rollen", store: "dm" }
 */
export function parseSmartShoppingInput(raw: string): ParsedShoppingInput {
  let working = raw.trim().replace(/\s+/g, ' ');
  if (working.length === 0) {
    return { name: '' };
  }

  let category: string | undefined;
  let store: string | undefined;
  let note: string | undefined;
  let quantity: string | undefined;

  // 1. Extract #category tags and @store tags separately
  working = working
    .replace(/(?:^|\s)([#@])([a-zA-ZäöüÄÖÜß0-9_-]+)/g, (match, prefix: string, tag: string) => {
      if (prefix === '@') {
        const formattedStore = formatStoreTag(tag);
        if (formattedStore) {
          store = formattedStore;
          return '';
        }
        return match;
      }
      const matched = matchCategoryTag(tag);
      if (matched) {
        category = matched;
        return '';
      }
      return match;
    })
    .trim()
    .replace(/\s+/g, ' ');

  // 2. Extract parenthesized note, e.g. "(unsweetened)"
  const parenMatch = /\(([^()]+)\)/.exec(working);
  if (parenMatch?.[1]) {
    const extractedNote = parenMatch[1].trim();
    if (extractedNote.length > 0) {
      note = extractedNote;
      working = working.replace(parenMatch[0], ' ').trim().replace(/\s+/g, ' ');
    }
  }

  // 3. Extract quantity + unit (leading compact -> leading word -> leading count -> trailing)
  const leadingCompact = LEADING_COMPACT_RE.exec(working);
  if (leadingCompact?.[1] && leadingCompact[2] && leadingCompact[3]) {
    quantity = formatCompactQuantity(leadingCompact[1], leadingCompact[2]);
    working = leadingCompact[3].trim();
  } else {
    const leadingWord = LEADING_WORD_RE.exec(working);
    if (leadingWord?.[1] && leadingWord[2] && leadingWord[3]) {
      quantity = `${leadingWord[1].replace(',', '.')} ${leadingWord[2]}`;
      working = leadingWord[3].trim();
    } else {
      const leadingCount = LEADING_COUNT_RE.exec(working);
      if (leadingCount?.[1] && leadingCount[2]) {
        quantity = leadingCount[1];
        working = leadingCount[2].trim();
      } else {
        const trailing = TRAILING_COMPACT_RE.exec(working);
        if (trailing?.[1]) {
          if (trailing[2] && trailing[3]) {
            quantity = `${trailing[3]}×`;
            working = trailing[1].trim();
          } else if (trailing[4] && trailing[5]) {
            quantity = formatCompactQuantity(trailing[4], trailing[5]);
            working = trailing[1].trim();
          }
        }
      }
    }
  }

  return {
    name: working || raw.trim(),
    quantity,
    note,
    category,
    store,
  };
}

export function enqueueShoppingOp(
  queue: readonly PendingShoppingOp[],
  op: PendingShoppingOp,
): PendingShoppingOp[] {
  if (op.kind === 'add') {
    return [...queue, op];
  }

  if (op.kind === 'toggle') {
    const tempAddIndex = queue.findIndex((q) => q.kind === 'add' && q.tempId === op.itemId);
    if (tempAddIndex !== -1) {
      return queue.map((entry, idx) =>
        idx === tempAddIndex && entry.kind === 'add'
          ? { ...entry, isChecked: op.isChecked, queuedAt: op.queuedAt }
          : entry,
      );
    }

    const filtered = queue.filter((q) => !(q.kind === 'toggle' && q.itemId === op.itemId));
    return [...filtered, op];
  }

  // kind === 'remove'
  const hasTempAdd = queue.some((q) => q.kind === 'add' && q.tempId === op.itemId);
  if (hasTempAdd) {
    return queue.filter((q) => !(q.kind === 'add' && q.tempId === op.itemId));
  }

  const filtered = queue.filter(
    (q) =>
      !(q.kind === 'toggle' && q.itemId === op.itemId) &&
      !(q.kind === 'remove' && q.itemId === op.itemId),
  );
  return [...filtered, op];
}

export function applyPendingOps(
  baseItems: readonly ShoppingItemView[],
  queue: readonly PendingShoppingOp[],
): ShoppingItemView[] {
  const byId = new Map<string, ShoppingItemView>();
  for (const item of baseItems) {
    byId.set(item.id, { ...item });
  }

  for (const op of queue) {
    if (op.kind === 'add') {
      byId.set(op.tempId, {
        id: op.tempId,
        name: op.name,
        category: op.category,
        store: op.store,
        quantity: op.quantity,
        note: op.note,
        isChecked: op.isChecked,
        createdAt: op.queuedAt,
        checkedAt: op.isChecked ? op.queuedAt : undefined,
        isPendingSync: true,
      });
    } else if (op.kind === 'toggle') {
      const existing = byId.get(op.itemId);
      if (existing) {
        byId.set(op.itemId, {
          ...existing,
          isChecked: op.isChecked,
          checkedAt: op.isChecked ? op.queuedAt : undefined,
          isPendingSync: true,
        });
      }
    } else if (op.kind === 'remove') {
      byId.delete(op.itemId);
    }
  }

  const merged = Array.from(byId.values());
  merged.sort((a, b) => {
    if (a.isChecked !== b.isChecked) {
      return a.isChecked ? 1 : -1;
    }
    if (a.isChecked && b.isChecked) {
      return (b.checkedAt ?? b.createdAt) - (a.checkedAt ?? a.createdAt);
    }
    return b.createdAt - a.createdAt;
  });

  return merged;
}

export function filterCatalogSuggestions(
  catalog: readonly CatalogEntryView[],
  query: string,
  limit = 6,
  locale?: string,
): CatalogEntryView[] {
  const normalized = normalizeMatchText(query);
  if (normalized.length === 0) {
    return [];
  }

  const isGerman = locale?.toLowerCase().startsWith('de') ?? false;

  const flatMatches = catalog.filter((entry) =>
    normalizeMatchText(entry.displayName).includes(normalized),
  );
  flatMatches.sort((a, b) => {
    const aStarts = normalizeMatchText(a.displayName).startsWith(normalized) ? 1 : 0;
    const bStarts = normalizeMatchText(b.displayName).startsWith(normalized) ? 1 : 0;
    if (aStarts !== bStarts) {
      return bStarts - aStarts;
    }
    if (b.useCount !== a.useCount) {
      return b.useCount - a.useCount;
    }
    return a.displayName.localeCompare(b.displayName);
  });

  const seen = new Set(flatMatches.map((entry) => normalizeMatchText(entry.displayName)));
  const results: CatalogEntryView[] = flatMatches.slice(0, limit);

  if (results.length < limit) {
    const starterMatches: {
      item: (typeof STARTER_GROCERY_CATALOG)[number];
      label: string;
      starts: number;
    }[] = [];
    for (const item of STARTER_GROCERY_CATALOG) {
      const label = isGerman ? (item.deName ?? item.displayName) : item.displayName;
      const normLabel = normalizeMatchText(label);
      const normEn = normalizeMatchText(item.displayName);
      const normDe = item.deName ? normalizeMatchText(item.deName) : undefined;
      if (seen.has(normLabel) || seen.has(normEn) || (normDe && seen.has(normDe))) continue;

      const labelStarts = normLabel.startsWith(normalized);
      const labelIncludes = normLabel.includes(normalized);
      const altStarts =
        normEn.startsWith(normalized) ||
        (normDe?.startsWith(normalized) ?? false) ||
        (item.aliases?.some((alias) => normalizeMatchText(alias).startsWith(normalized)) ?? false);
      const altIncludes =
        normEn.includes(normalized) ||
        (normDe?.includes(normalized) ?? false) ||
        (item.aliases?.some((alias) => normalizeMatchText(alias).includes(normalized)) ?? false);

      if (labelStarts || labelIncludes || altStarts || altIncludes) {
        starterMatches.push({
          item,
          label,
          starts: labelStarts ? 2 : altStarts ? 1 : 0,
        });
      }
    }

    starterMatches.sort((a, b) => b.starts - a.starts || a.label.localeCompare(b.label));

    for (const match of starterMatches) {
      if (results.length >= limit) break;
      results.push({
        id: `starter:${normalizeMatchText(match.item.displayName)}`,
        normalizedName: match.label.toLowerCase(),
        displayName: match.label,
        defaultCategory: match.item.category,
        defaultStore: match.item.store,
        useCount: 0,
      });
    }
  }

  return results;
}

/**
 * Parses user-typed currency amounts supporting both dot ("12.50") and comma ("12,50")
 * decimal separators into positive integer cents. Returns null for invalid or <= 0 inputs.
 */
export function parseCurrencyAmountToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (cleaned.length === 0) {
    return null;
  }

  const normalized = cleaned.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return null;
  }

  const [wholePart = '0', fracPart = ''] = normalized.split('.');
  const cents = Number.parseInt(wholePart, 10) * 100 + Number.parseInt(fracPart.padEnd(2, '0'), 10);
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    return null;
  }

  return cents;
}

export function formatCents(amountCents: number, currency: string, locale?: string): string {
  const isGerman = locale?.toLowerCase().startsWith('de') ?? false;
  const raw = (amountCents / 100).toFixed(2);
  const value = isGerman ? raw.replace('.', ',') : raw;
  if (isGerman) {
    switch (currency) {
      case 'EUR':
        return `${value} €`;
      case 'USD':
        return `${value} $`;
      case 'GBP':
        return `${value} £`;
      default:
        return `${value} ${currency}`;
    }
  }
  switch (currency) {
    case 'EUR':
      return `€${value}`;
    case 'USD':
      return `$${value}`;
    case 'GBP':
      return `£${value}`;
    default:
      return `${currency} ${value}`;
  }
}

/**
 * Increments a leading integer quantity while preserving units/suffixes:
 * - "2L" -> "3L"
 * - "2 packs" -> "3 packs"
 * - "2×" -> "3×"
 * - "2" -> "3"
 * Returns null for non-integer quantities like "500g" (> 20) or "1.5kg" so tapping won't do awkward jumps.
 */
export function bumpQuantityString(current: string | undefined): string | null {
  if (!current) return null;
  const trimmed = current.trim();
  const match = /^(\d+)([^\d.].*)?$/.exec(trimmed);
  if (!match?.[1]) return null;
  const num = Number.parseInt(match[1], 10);
  const rest = match[2] ?? '';
  // Skip large gram/ml numbers like "500g" -> "501g" which aren't useful to +1
  if (num >= 20 && /^(g|mg|ml|cl)$/i.test(rest.trim())) {
    return null;
  }
  return `${num + 1}${rest}`;
}
