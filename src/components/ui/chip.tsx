import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import { Pressable, Text } from 'react-native';

import { cn } from '@/lib/cn';

export const chipVariants = cva('rounded-full px-3.5 py-1.5', {
  variants: {
    tone: {
      accent: '',
      ink: '',
    },
    selected: {
      true: '',
      false: 'bg-surface-muted',
    },
  },
  compoundVariants: [
    { tone: 'accent', selected: true, className: 'bg-accent' },
    { tone: 'ink', selected: true, className: 'bg-ink' },
  ],
  defaultVariants: {
    tone: 'accent',
    selected: false,
  },
});

export const chipTextVariants = cva('text-xs font-medium', {
  variants: {
    tone: {
      accent: '',
      ink: '',
    },
    selected: {
      true: '',
      false: 'text-ink-muted',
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
