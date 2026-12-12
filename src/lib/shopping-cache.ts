import { createMMKV } from 'react-native-mmkv';

export interface CachedShoppingItem {
  id: string;
  name: string;
  category?: string;
  quantity?: string;
  note?: string;
  isChecked: boolean;
}

const ITEMS_KEY_PREFIX = 'shopping:items:';

const storage = createMMKV({ id: 'shared-shopping-cache' });

export function readCachedShoppingItems(flatId: string): CachedShoppingItem[] {
  const raw = storage.getString(`${ITEMS_KEY_PREFIX}${flatId}`);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CachedShoppingItem[]) : [];
  } catch {
    return [];
  }
}

export function writeCachedShoppingItems(
  flatId: string,
  items: readonly CachedShoppingItem[],
): void {
  storage.set(`${ITEMS_KEY_PREFIX}${flatId}`, JSON.stringify(items));
}
