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
  const activeStyle = tone === 'ink' ? 'bg-ink' : 'bg-accent';
  const activeTextStyle = tone === 'ink' ? 'text-canvas' : 'text-white';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={cn(
        'rounded-full px-3.5 py-1.5',
        selected ? activeStyle : 'bg-surface-muted',
        className,
      )}
    >
      <Text className={cn('text-xs font-medium', selected ? activeTextStyle : 'text-ink-muted')}>
        {label}
      </Text>
    </Pressable>
  );
}
