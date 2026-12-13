import { Pressable, Text } from 'react-native';

import { cn } from '@/lib/cn';

interface ChipProps {
  label: string;
  selected?: boolean;
  tone?: 'accent' | 'ink';
  onPress: () => void;
  className?: string;
}

export function Chip({ label, selected = false, tone = 'accent', onPress, className }: ChipProps) {
  const activeStyle = tone === 'ink' ? 'border-ink bg-ink' : 'border-accent bg-accent-soft';
  const activeTextStyle = tone === 'ink' ? 'text-canvas' : 'text-accent';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={cn(
        'rounded-full border px-3.5 py-1.5',
        selected ? activeStyle : 'border-border bg-surface',
        className,
      )}
    >
      <Text className={cn('text-xs font-semibold', selected ? activeTextStyle : 'text-ink-muted')}>
        {label}
      </Text>
    </Pressable>
  );
}
