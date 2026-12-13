import type { PropsWithChildren } from 'react';
import { Text, View } from 'react-native';
import type { TextProps, ViewProps } from 'react-native';

import { cn } from '@/lib/cn';

interface CardProps extends PropsWithChildren<ViewProps> {
  padded?: boolean;
  bordered?: boolean;
}

export function Card({
  padded = true,
  bordered = false,
  className,
  children,
  ...props
}: CardProps) {
  return (
    <View
      {...props}
      className={cn(
        'rounded-2xl bg-surface',
        bordered ? 'border border-border' : undefined,
        padded ? 'p-4' : undefined,
        className,
      )}
    >
      {children}
    </View>
  );
}

export function SectionLabel({ className, children, ...props }: TextProps) {
  return (
    <Text {...props} className={cn('text-[13px] font-medium text-ink-muted', className)}>
      {children}
    </Text>
  );
}
