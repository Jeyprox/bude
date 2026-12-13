import { Stack } from 'expo-router';
import type { PropsWithChildren, ReactNode } from 'react';

interface ScreenShellProps extends PropsWithChildren {
  title: string;
  subtitle?: string;
  rightAction?: ReactNode;
}

export function ScreenShell({ title, rightAction, children }: ScreenShellProps) {
  return (
    <>
      <Stack.Screen
        options={
          rightAction
            ? {
                title,
                headerRight: () => rightAction,
              }
            : { title }
        }
      />
      {children}
    </>
  );
}
