import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import { Pressable, Text } from 'react-native';

import { cn } from '@/lib/cn';

export const chipVariants = cva('rounded-full border px-3.5 py-2', {
  variants: {
    tone: {
      accent: '',
      ink: '',
    },
    selected: {
      true: '',
      false: 'border-border bg-surface/90 active:bg-surface-muted active:opacity-80',
    },
  },
  compoundVariants: [
    { tone: 'accent', selected: true, className: 'border-accent bg-accent active:opacity-85' },
    { tone: 'ink', selected: true, className: 'border-ink bg-ink active:opacity-85' },
  ],
  defaultVariants: {
    tone: 'accent',
    selected: false,
  },
});

export const chipTextVariants = cva('text-[13px] font-medium', {
  variants: {
    tone: {
      accent: '',
      ink: '',
    },
    selected: {
      true: '',
      false: 'text-ink',
    },
  },
  compoundVariants: [
    { tone: 'accent', selected: true, className: 'text-white' },
    { tone: 'ink', selected: true, className: 'text-canvas' },
  ],
  defaultVariants: {
    tone: 'accent',
    selected: false,
  },
});

export interface ChipProps extends VariantProps<typeof chipVariants> {
  label: string;
  onPress: () => void;
  className?: string;
}

export function Chip({ label, selected = false, tone = 'accent', onPress, className }: ChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(selected) }}
      onPress={onPress}
      className={cn(chipVariants({ tone, selected }), className)}
    >
      <Text className={chipTextVariants({ tone, selected })}>{label}</Text>
    </Pressable>
  );
}
