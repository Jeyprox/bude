import { createMMKV } from 'react-native-mmkv';

import type {
  CatalogEntryView,
  PendingShoppingOp,
  ShoppingItemView,
} from '@/domain/shopping/offline';

const ITEMS_KEY_PREFIX = 'shopping:items:';
const CATALOG_KEY_PREFIX = 'shopping:catalog:';
const QUEUE_KEY_PREFIX = 'shopping:queue:';

const storage = createMMKV({ id: 'shared-shopping-cache' });

function readJsonArray<T>(key: string): T[] {
  const raw = storage.getString(key);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function readCachedShoppingItems(flatId: string): ShoppingItemView[] {
  return readJsonArray<ShoppingItemView>(`${ITEMS_KEY_PREFIX}${flatId}`);
}

export function writeCachedShoppingItems(flatId: string, items: readonly ShoppingItemView[]): void {
  storage.set(`${ITEMS_KEY_PREFIX}${flatId}`, JSON.stringify(items));
}

export function readCachedCatalog(flatId: string): CatalogEntryView[] {
  return readJsonArray<CatalogEntryView>(`${CATALOG_KEY_PREFIX}${flatId}`);
}

export function writeCachedCatalog(flatId: string, entries: readonly CatalogEntryView[]): void {
  storage.set(`${CATALOG_KEY_PREFIX}${flatId}`, JSON.stringify(entries));
}

export function readPendingShoppingOps(flatId: string): PendingShoppingOp[] {
  return readJsonArray<PendingShoppingOp>(`${QUEUE_KEY_PREFIX}${flatId}`);
}

export function writePendingShoppingOps(flatId: string, ops: readonly PendingShoppingOp[]): void {
  storage.set(`${QUEUE_KEY_PREFIX}${flatId}`, JSON.stringify(ops));
}
