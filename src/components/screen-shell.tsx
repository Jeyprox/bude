import { Stack } from 'expo-router';
import type { PropsWithChildren, ReactNode } from 'react';

interface ScreenSearchBarOptions {
  placeholder?: string;
  onChangeText: (text: string) => void;
  onCancel?: () => void;
}

interface ScreenShellProps extends PropsWithChildren {
  title: string;
  subtitle?: string;
  largeTitle?: boolean;
  rightAction?: ReactNode;
  searchBar?: ScreenSearchBarOptions;
}

export function ScreenShell({
  title,
  largeTitle,
  rightAction,
  searchBar,
  children,
}: ScreenShellProps) {
  return (
    <>
      <Stack.Screen
        options={{
          title,
          ...(largeTitle !== undefined ? { headerLargeTitleEnabled: largeTitle } : {}),
          ...(rightAction ? { headerRight: () => rightAction } : {}),
          ...(searchBar
            ? {
                headerSearchBarOptions: {
                  placeholder: searchBar.placeholder ?? 'Search…',
                  hideWhenScrolling: true,
                  onChangeText: (event) => searchBar.onChangeText(event.nativeEvent.text),
                  onCancelButtonPress: () => {
                    searchBar.onChangeText('');
                    searchBar.onCancel?.();
                  },
                },
              }
            : {}),
        }}
      />
      {children}
    </>
  );
}
