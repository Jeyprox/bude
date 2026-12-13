import { Text, View } from 'react-native';

import { cn } from '@/lib/cn';

type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  className?: string;
}

const CONTAINER_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-muted',
  accent: 'bg-accent-soft',
  success: 'bg-success-soft',
  warning: 'bg-warning-soft',
  danger: 'bg-danger-soft',
};

const TEXT_TONES: Record<BadgeTone, string> = {
  neutral: 'text-ink-muted',
  accent: 'text-accent',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

export function Badge({ label, tone = 'neutral', className }: BadgeProps) {
  return (
    <View className={cn('rounded-full px-2.5 py-0.5', CONTAINER_TONES[tone], className)}>
      <Text className={cn('text-xs font-semibold', TEXT_TONES[tone])}>{label}</Text>
    </View>
  );
}
