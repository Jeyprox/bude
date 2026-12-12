import type { PropsWithChildren } from 'react';
import { Text, View } from 'react-native';

interface ScreenShellProps extends PropsWithChildren {
  title: string;
  subtitle?: string;
}

export function ScreenShell({ title, subtitle, children }: ScreenShellProps) {
  return (
    <View className="flex-1 bg-neutral-50 pt-safe dark:bg-neutral-950">
      <View className="flex-1 px-5 pt-4">
        <Text className="text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-50">
          {title}
        </Text>
        {subtitle ? (
          <Text className="mt-1 text-base text-neutral-500 dark:text-neutral-400">{subtitle}</Text>
        ) : null}
        <View className="mt-6 flex-1">{children}</View>
      </View>
    </View>
  );
}
