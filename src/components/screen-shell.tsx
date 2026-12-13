import { Stack } from 'expo-router';
import type { PropsWithChildren, ReactNode } from 'react';

interface ScreenShellProps extends PropsWithChildren {
  title: string;
  subtitle?: string;
  largeTitle?: boolean;
  rightAction?: ReactNode;
}

export function ScreenShell({ title, largeTitle, rightAction, children }: ScreenShellProps) {
  return (
    <>
      <Stack.Screen
        options={{
          title,
          ...(largeTitle !== undefined ? { headerLargeTitleEnabled: largeTitle } : {}),
          ...(rightAction ? { headerRight: () => rightAction } : {}),
        }}
      />
      {children}
    </>
  );
}
