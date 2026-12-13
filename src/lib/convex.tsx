import { ConvexAuthProvider } from '@convex-dev/auth/react';
import type { TokenStorage } from '@convex-dev/auth/react';
import { ConvexReactClient } from 'convex/react';
import { ConvexQueryCacheProvider } from 'convex-helpers/react/cache';
import * as SecureStore from 'expo-secure-store';
import type { PropsWithChildren } from 'react';
import { Platform } from 'react-native';

import { api } from '@/convex/_generated/api';

const convexUrl = process.env.EXPO_PUBLIC_CONVEX_URL;

export const convex = convexUrl
  ? new ConvexReactClient(convexUrl, {
      unsavedChangesWarning: false,
    })
  : null;

const KEYCHAIN_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

const memoryFallback = new Map<string, string>();

const secureStorage: TokenStorage | undefined =
  Platform.OS === 'web'
    ? undefined
    : {
        getItem: async (key) => {
          try {
            const value = await SecureStore.getItemAsync(key, KEYCHAIN_OPTIONS);
            if (value !== null) {
              memoryFallback.set(key, value);
            }
            return value;
          } catch {
            // iOS Keychain can throw "User interaction is not allowed" during background wakeup
            return memoryFallback.get(key) ?? null;
          }
        },
        setItem: async (key, value) => {
          memoryFallback.set(key, value);
          try {
            await SecureStore.setItemAsync(key, value, KEYCHAIN_OPTIONS);
          } catch {
            // Keep in-memory value if Keychain is transiently locked
          }
        },
        removeItem: async (key) => {
          memoryFallback.delete(key);
          try {
            await SecureStore.deleteItemAsync(key, KEYCHAIN_OPTIONS);
          } catch {
            // Ignore transient Keychain lock errors on cleanup
          }
        },
      };

const authApi = {
  refreshSession: api.auth.refreshSession,
  signOut: api.auth.signOut,
  isAuthenticated: api.auth.isAuthenticated,
};

export function ConvexAppProvider({ children }: PropsWithChildren) {
  if (!convex) {
    return children;
  }

  return (
    <ConvexAuthProvider client={convex} api={authApi} storage={secureStorage} ambientSignIns={[]}>
      <ConvexQueryCacheProvider>{children}</ConvexQueryCacheProvider>
    </ConvexAuthProvider>
  );
}
