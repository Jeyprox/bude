import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import { Text, View } from 'react-native';

import { cn } from '@/lib/cn';

export const badgeVariants = cva('rounded-full px-2.5 py-0.5', {
  variants: {
    tone: {
      neutral: 'bg-surface-muted',
      accent: 'bg-accent-soft',
      success: 'bg-success-soft',
      warning: 'bg-warning-soft',
      danger: 'bg-danger-soft',
    },
  },
  defaultVariants: {
    tone: 'neutral',
  },
});

export const badgeTextVariants = cva('text-xs font-semibold', {
  variants: {
    tone: {
      neutral: 'text-ink-muted',
      accent: 'text-accent',
      success: 'text-success',
      warning: 'text-warning',
      danger: 'text-danger',
    },
  },
  defaultVariants: {
    tone: 'neutral',
  },
});

export interface BadgeProps extends VariantProps<typeof badgeVariants> {
  label: string;
  className?: string;
}

export function Badge({ label, tone = 'neutral', className }: BadgeProps) {
  return (
    <View className={cn(badgeVariants({ tone }), className)}>
      <Text className={badgeTextVariants({ tone })}>{label}</Text>
    </View>
  );
}
