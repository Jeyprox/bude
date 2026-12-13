import type { PropsWithChildren } from 'react';
import { Text, View } from 'react-native';
import type { TextProps, ViewProps } from 'react-native';

import { cn } from '@/lib/cn';

interface CardProps extends PropsWithChildren<ViewProps> {
  padded?: boolean;
}

export function Card({ padded = true, className, children, ...props }: CardProps) {
  return (
    <View
      {...props}
      className={cn(
        'rounded-3xl border border-border bg-surface',
        padded ? 'p-5' : undefined,
        className,
      )}
    >
      {children}
    </View>
  );
}

export function SectionLabel({ className, children, ...props }: TextProps) {
  return (
    <Text
      {...props}
      className={cn('text-xs font-semibold tracking-wider text-ink-muted uppercase', className)}
    >
      {children}
    </Text>
  );
}
