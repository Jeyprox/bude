import { Pressable, Text, View } from 'react-native';

import { cn } from '@/lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
}: SegmentedControlProps<T>) {
  return (
    <View
      className={cn('flex-row rounded-2xl bg-surface-muted p-1', className)}
      accessibilityRole="tablist"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option.value)}
            className={cn(
              'flex-1 items-center rounded-xl py-2.5',
              active ? 'bg-surface' : undefined,
            )}
          >
            <Text className={cn('text-sm font-semibold', active ? 'text-ink' : 'text-ink-muted')}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
