import { ActivityIndicator, Pressable, Text } from 'react-native';
import type { PressableProps } from 'react-native';

import { cn } from '@/lib/cn';

type ButtonVariant = 'primary' | 'secondary' | 'success' | 'danger' | 'ghost';
type ButtonSize = 'sm' | 'md';

interface ButtonProps extends Omit<PressableProps, 'children'> {
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  className?: string;
  labelClassName?: string;
}

const CONTAINER_STYLES: Record<ButtonVariant, string> = {
  primary: 'bg-accent active:opacity-90',
  secondary: 'border border-border bg-surface-muted active:opacity-80',
  success: 'bg-success active:opacity-90',
  danger: 'border border-danger/30 bg-danger-soft active:opacity-80',
  ghost: 'bg-transparent active:opacity-70',
};

const TEXT_STYLES: Record<ButtonVariant, string> = {
  primary: 'text-white',
  secondary: 'text-ink',
  success: 'text-white',
  danger: 'text-danger',
  ghost: 'text-ink-muted',
};

const SIZE_STYLES: Record<ButtonSize, string> = {
  sm: 'rounded-xl px-3.5 py-2.5',
  md: 'rounded-2xl px-4 py-3.5',
};

export function Button({
  label,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className,
  labelClassName,
  ...props
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);
  const spinnerColor = variant === 'primary' || variant === 'success' ? '#ffffff' : undefined;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={isDisabled}
      className={cn(
        'items-center justify-center',
        SIZE_STYLES[size],
        CONTAINER_STYLES[variant],
        isDisabled ? 'opacity-45' : undefined,
        className,
      )}
      {...props}
    >
      {loading ? (
        <ActivityIndicator color={spinnerColor} size="small" />
      ) : (
        <Text
          className={cn(
            size === 'sm' ? 'text-sm font-semibold' : 'text-base font-semibold',
            TEXT_STYLES[variant],
            labelClassName,
          )}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}
