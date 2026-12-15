import { useConvexConnectionState, useMutation, useQuery } from 'convex/react';
import { useNetworkState } from 'expo-network';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { applyPendingOps, enqueueShoppingOp } from '@/domain/shopping/offline';
import type { PendingShoppingOp, ShoppingItemView } from '@/domain/shopping/offline';
import {
  readCachedCatalog,
  readCachedShoppingItems,
  readPendingShoppingOps,
  writeCachedCatalog,
  writeCachedShoppingItems,
  writePendingShoppingOps,
} from '@/lib/shopping-cache';

function makeLocalId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface AddShoppingItemInput {
  name: string;
  category?: string;
  store?: string;
  quantity?: string;
  note?: string;
}

export function useShoppingList(flatId: Id<'flats'> | undefined) {
  const network = useNetworkState();
  const connectionState = useConvexConnectionState();

  const serverItems = useQuery(api.shopping.listItems, flatId ? { flatId } : 'skip');
  const serverCatalog = useQuery(api.shopping.listCatalog, flatId ? { flatId } : 'skip');

  const addItemMutation = useMutation(api.shopping.addItem);
  const toggleItemMutation = useMutation(api.shopping.toggleItem);
  const removeItemMutation = useMutation(api.shopping.removeItem);
  const clearCheckedMutation = useMutation(api.shopping.clearCheckedItems);

  // Offline-only persisted queue (only populated when offline or a mutation fails)
  const [offlineQueueState, setOfflineQueueState] = useState<{
    flatId: string | undefined;
    ops: PendingShoppingOp[];
  }>(() => ({
    flatId,
    ops: flatId ? readPendingShoppingOps(flatId) : [],
  }));

  // In-flight online optimistic ops (never shown as "offline/syncing")
  const [optimisticOps, setOptimisticOps] = useState<PendingShoppingOp[]>([]);
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);

  const flushingRef = useRef(false);

  const offlineOps = useMemo(() => {
    if (!flatId) {
      return [];
    }
    return offlineQueueState.flatId === flatId
      ? offlineQueueState.ops
      : readPendingShoppingOps(flatId);
  }, [flatId, offlineQueueState]);

  // Persist live server items to MMKV whenever they arrive
  useEffect(() => {
    if (!flatId || serverItems === undefined) {
      return;
    }
    const normalized: ShoppingItemView[] = serverItems.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      store: item.store,
      quantity: item.quantity,
      note: item.note,
      unitPriceCents: item.unitPriceCents,
      priceConfirmed: item.priceConfirmed,
      isChecked: item.isChecked,
      createdAt: item.createdAt,
      checkedAt: item.checkedAt,
    }));
    writeCachedShoppingItems(flatId, normalized);
  }, [flatId, serverItems]);

  // Persist live catalog to MMKV
  useEffect(() => {
    if (!flatId || serverCatalog === undefined) {
      return;
    }
    writeCachedCatalog(flatId, serverCatalog);
  }, [flatId, serverCatalog]);

  const isOffline =
    network.isConnected === false ||
    network.isInternetReachable === false ||
    !connectionState.isWebSocketConnected;

  const updateOfflineQueue = useCallback(
    (updater: (prev: PendingShoppingOp[]) => PendingShoppingOp[]) => {
      if (!flatId) {
        return;
      }
      setOfflineQueueState((prev) => {
        const base = prev.flatId === flatId ? prev.ops : readPendingShoppingOps(flatId);
        const next = updater(base);
        writePendingShoppingOps(flatId, next);
        return { flatId, ops: next };
      });
    },
    [flatId],
  );

  // Flush queued offline MMKV mutations sequentially when connectivity returns
  useEffect(() => {
    if (!flatId || isOffline || offlineOps.length === 0 || flushingRef.current) {
      return;
    }

    flushingRef.current = true;
    const opsToFlush = [...offlineOps];

    void (async () => {
      setIsSyncingOffline(true);
      try {
        for (const op of opsToFlush) {
          if (op.kind === 'add') {
            const { itemId } = await addItemMutation({
              flatId,
              name: op.name,
              category: op.category,
              store: op.store,
              quantity: op.quantity,
              note: op.note,
            });
            if (op.isChecked) {
              await toggleItemMutation({ itemId, isChecked: true });
            }
          } else if (op.kind === 'toggle') {
            await toggleItemMutation({
              itemId: op.itemId as Id<'shoppingItems'>,
              isChecked: op.isChecked,
            });
          } else if (op.kind === 'remove') {
            await removeItemMutation({
              itemId: op.itemId as Id<'shoppingItems'>,
            });
          }

          updateOfflineQueue((prev) => prev.filter((entry) => entry.opId !== op.opId));
        }
      } catch {
        // Leave remaining ops queued for the next reconnect cycle
      } finally {
        flushingRef.current = false;
        setIsSyncingOffline(false);
      }
    })();
  }, [
    addItemMutation,
    flatId,
    isOffline,
    offlineOps,
    removeItemMutation,
    toggleItemMutation,
    updateOfflineQueue,
  ]);

  const addItem = useCallback(
    async (input: AddShoppingItemInput) => {
      if (!flatId) {
        return;
      }

      const trimmedName = input.name.trim();
      if (trimmedName.length === 0) {
        return;
      }

      const category = input.category?.trim() || undefined;
      const store = input.store?.trim() || undefined;
      const quantity = input.quantity?.trim() || undefined;
      const note = input.note?.trim() || undefined;

      const op: PendingShoppingOp = {
        kind: 'add',
        opId: makeLocalId('op'),
        tempId: makeLocalId('temp'),
        name: trimmedName,
        category,
        store,
        quantity,
        note,
        isChecked: false,
        queuedAt: Date.now(),
      };

      if (isOffline) {
        updateOfflineQueue((prev) => enqueueShoppingOp(prev, op));
        return;
      }

      setOptimisticOps((prev) => enqueueShoppingOp(prev, op));
      try {
        await addItemMutation({
          flatId,
          name: trimmedName,
          category,
          store,
          quantity,
          note,
        });
      } catch {
        updateOfflineQueue((prev) => enqueueShoppingOp(prev, op));
      } finally {
        setOptimisticOps((prev) => prev.filter((entry) => entry.opId !== op.opId));
      }
    },
    [addItemMutation, flatId, isOffline, updateOfflineQueue],
  );

  const toggleItem = useCallback(
    async (itemId: string, nextChecked: boolean) => {
      if (!flatId) {
        return;
      }

      const isTemp = itemId.startsWith('temp-');
      const op: PendingShoppingOp = {
        kind: 'toggle',
        opId: makeLocalId('op'),
        itemId,
        isChecked: nextChecked,
        queuedAt: Date.now(),
      };

      if (isTemp || isOffline) {
        updateOfflineQueue((prev) => enqueueShoppingOp(prev, op));
        return;
      }

      setOptimisticOps((prev) => enqueueShoppingOp(prev, op));
      try {
        await toggleItemMutation({
          itemId: itemId as Id<'shoppingItems'>,
          isChecked: nextChecked,
        });
      } catch {
        updateOfflineQueue((prev) => enqueueShoppingOp(prev, op));
      } finally {
        setOptimisticOps((prev) => prev.filter((entry) => entry.opId !== op.opId));
      }
    },
    [flatId, isOffline, toggleItemMutation, updateOfflineQueue],
  );

  const removeItem = useCallback(
    async (itemId: string) => {
      if (!flatId) {
        return;
      }

      const isTemp = itemId.startsWith('temp-');
      const op: PendingShoppingOp = {
        kind: 'remove',
        opId: makeLocalId('op'),
        itemId,
        queuedAt: Date.now(),
      };

      if (isTemp || isOffline) {
        updateOfflineQueue((prev) => enqueueShoppingOp(prev, op));
        return;
      }

      setOptimisticOps((prev) => enqueueShoppingOp(prev, op));
      try {
        await removeItemMutation({ itemId: itemId as Id<'shoppingItems'> });
      } catch {
        updateOfflineQueue((prev) => enqueueShoppingOp(prev, op));
      } finally {
        setOptimisticOps((prev) => prev.filter((entry) => entry.opId !== op.opId));
      }
    },
    [flatId, isOffline, removeItemMutation, updateOfflineQueue],
  );

  const clearChecked = useCallback(async () => {
    if (!flatId || isOffline) {
      return;
    }
    await clearCheckedMutation({ flatId });
  }, [clearCheckedMutation, flatId, isOffline]);

  const baseItems: ShoppingItemView[] = useMemo(() => {
    if (serverItems !== undefined) {
      return serverItems.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        store: item.store,
        quantity: item.quantity,
        note: item.note,
        unitPriceCents: item.unitPriceCents,
        priceConfirmed: item.priceConfirmed,
        isChecked: item.isChecked,
        createdAt: item.createdAt,
        checkedAt: item.checkedAt,
      }));
    }
    return flatId ? readCachedShoppingItems(flatId) : [];
  }, [flatId, serverItems]);

  const items = useMemo(() => {
    const withOffline = applyPendingOps(baseItems, offlineOps);
    if (optimisticOps.length === 0) {
      return withOffline;
    }
    const offlineIds = new Set(
      withOffline.filter((item) => item.isPendingSync).map((item) => item.id),
    );
    return applyPendingOps(withOffline, optimisticOps).map((item) => ({
      ...item,
      isPendingSync: offlineIds.has(item.id),
    }));
  }, [baseItems, offlineOps, optimisticOps]);

  const catalog = useMemo(
    () => serverCatalog ?? (flatId ? readCachedCatalog(flatId) : []),
    [flatId, serverCatalog],
  );
  const isInitialLoading = serverItems === undefined && baseItems.length === 0 && !isOffline;

  return {
    items,
    catalog,
    isOffline,
    isSyncingOffline,
    offlinePendingCount: offlineOps.length,
    isInitialLoading,
    addItem,
    toggleItem,
    removeItem,
    clearChecked,
  };
}
