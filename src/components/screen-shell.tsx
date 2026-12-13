import type { PropsWithChildren, ReactNode } from 'react';
import { Text, View } from 'react-native';

interface ScreenShellProps extends PropsWithChildren {
  title: string;
  subtitle?: string;
  rightAction?: ReactNode;
}

export function ScreenShell({ title, subtitle, rightAction, children }: ScreenShellProps) {
  return (
    <View className="flex-1 bg-canvas pt-safe">
      <View className="flex-1 px-5 pt-3">
        <View className="flex-row items-center justify-between gap-3">
          <View className="min-w-0 flex-1">
            <Text className="text-[28px] font-bold tracking-tight text-ink">{title}</Text>
            {subtitle ? (
              <Text className="mt-0.5 text-[14px] text-ink-muted">{subtitle}</Text>
            ) : null}
          </View>
          {rightAction ? <View>{rightAction}</View> : null}
        </View>
        <View className="mt-5 flex-1">{children}</View>
      </View>
    </View>
  );
}
