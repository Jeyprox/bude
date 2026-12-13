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

const secureStorage: TokenStorage | undefined =
  Platform.OS === 'web'
    ? undefined
    : {
        getItem: (key) => SecureStore.getItemAsync(key),
        setItem: (key, value) => SecureStore.setItemAsync(key, value),
        removeItem: (key) => SecureStore.deleteItemAsync(key),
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
