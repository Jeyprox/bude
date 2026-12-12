import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { ConvexQueryCacheProvider } from 'convex-helpers/react/cache';
import type { PropsWithChildren } from 'react';

const convexUrl = process.env.EXPO_PUBLIC_CONVEX_URL;

export const convex = convexUrl
  ? new ConvexReactClient(convexUrl, {
      unsavedChangesWarning: false,
    })
  : null;

export function ConvexAppProvider({ children }: PropsWithChildren) {
  if (!convex) {
    return children;
  }

  return (
    <ConvexProvider client={convex}>
      <ConvexQueryCacheProvider>{children}</ConvexQueryCacheProvider>
    </ConvexProvider>
  );
}
