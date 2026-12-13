export interface ShoppingItemView {
  id: string;
  name: string;
  category?: string;
  quantity?: string;
  note?: string;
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
  useCount: number;
}

export type PendingShoppingOp =
  | {
      kind: 'add';
      opId: string;
      tempId: string;
      name: string;
      category?: string;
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

export const SHOPPING_CATEGORIES = [
  'Produce',
  'Dairy',
  'Bakery',
  'Pantry',
  'Household',
  'dm',
  'Other',
] as const;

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
  limit = 5,
): CatalogEntryView[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return [];
  }

  const matches = catalog.filter((entry) => entry.normalizedName.includes(normalized));
  matches.sort((a, b) => {
    const aStarts = a.normalizedName.startsWith(normalized) ? 1 : 0;
    const bStarts = b.normalizedName.startsWith(normalized) ? 1 : 0;
    if (aStarts !== bStarts) {
      return bStarts - aStarts;
    }
    if (b.useCount !== a.useCount) {
      return b.useCount - a.useCount;
    }
    return a.displayName.localeCompare(b.displayName);
  });

  return matches.slice(0, limit);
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

export function formatCents(amountCents: number, currency: string): string {
  const value = (amountCents / 100).toFixed(2);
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
