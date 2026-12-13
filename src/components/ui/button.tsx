import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { PressableProps } from 'react-native';

import { cn } from '@/lib/cn';

type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'success'
  | 'danger'
  | 'destructive-outline'
  | 'ghost';
type ButtonSize = 'sm' | 'md';

interface ButtonProps extends Omit<PressableProps, 'children'> {
  label?: string;
  icon?: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  className?: string;
  labelClassName?: string;
}

const CONTAINER_STYLES: Record<ButtonVariant, string> = {
  primary: 'bg-accent active:opacity-85',
  secondary: 'bg-surface-muted active:opacity-75',
  success: 'bg-success active:opacity-85',
  danger: 'bg-danger-soft active:opacity-75',
  'destructive-outline': 'border border-danger/35 bg-transparent active:bg-danger-soft/60',
  ghost: 'bg-transparent active:opacity-65',
};

const TEXT_STYLES: Record<ButtonVariant, string> = {
  primary: 'text-white',
  secondary: 'text-ink',
  success: 'text-white',
  danger: 'text-danger',
  'destructive-outline': 'text-danger',
  ghost: 'text-ink-muted',
};

const SIZE_STYLES: Record<ButtonSize, string> = {
  sm: 'rounded-xl px-3.5 py-2',
  md: 'rounded-xl px-4 py-3.5',
};

export function Button({
  label,
  icon,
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
        'flex-row items-center justify-center gap-1.5',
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
        <>
          {icon ? <View>{icon}</View> : null}
          {label ? (
            <Text
              className={cn(
                size === 'sm' ? 'text-sm font-semibold' : 'text-base font-semibold',
                TEXT_STYLES[variant],
                labelClassName,
              )}
            >
              {label}
            </Text>
          ) : null}
        </>
      )}
    </Pressable>
  );
}
