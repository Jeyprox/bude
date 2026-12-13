import { useEffect, useMemo } from 'react';
import { createMMKV } from 'react-native-mmkv';

const queryStorage = createMMKV({ id: 'shared-query-cache' });

function readCachedValue<T>(key: string): T | undefined {
  const raw = queryStorage.getString(key);
  if (!raw) {
    return undefined;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

export function clearQueryCache(): void {
  queryStorage.clearAll();
}

/**
 * Hydrates a Convex query synchronously from MMKV on cold start so tabs render
 * immediately without a spinner flash, then seamlessly switches to live Convex
 * data once subscribed.
 */
export function useCachedQueryData<T>(key: string | null, liveData: T | undefined): T | undefined {
  const cached = useMemo(() => {
    if (!key) {
      return undefined;
    }
    return readCachedValue<T>(key);
  }, [key]);

  useEffect(() => {
    if (!key || liveData === undefined) {
      return;
    }
    try {
      queryStorage.set(key, JSON.stringify(liveData));
    } catch {
      // Ignore non-serializable or storage-full errors.
    }
  }, [key, liveData]);

  return liveData !== undefined ? liveData : cached;
}
