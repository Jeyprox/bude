import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { PressableProps } from 'react-native';

import { cn } from '@/lib/cn';

export const buttonVariants = cva('flex-row items-center justify-center gap-1.5', {
  variants: {
    variant: {
      primary: 'bg-accent active:opacity-85',
      secondary: 'bg-surface-muted active:opacity-75',
      success: 'bg-success active:opacity-85',
      danger: 'bg-danger-soft active:opacity-75',
      'destructive-outline': 'border border-danger/30 bg-danger/8 active:bg-danger/15',
      ghost: 'bg-transparent active:opacity-65',
    },
    size: {
      sm: 'rounded-xl px-3.5 py-2',
      md: 'rounded-xl px-4 py-3.5',
    },
  },
  defaultVariants: {
    variant: 'primary',
    size: 'md',
  },
});

export const buttonTextVariants = cva('font-semibold', {
  variants: {
    variant: {
      primary: 'text-white',
      secondary: 'text-ink',
      success: 'text-white',
      danger: 'text-danger',
      'destructive-outline': 'text-danger',
      ghost: 'text-ink-muted',
    },
    size: {
      sm: 'text-sm',
      md: 'text-base',
    },
  },
  defaultVariants: {
    variant: 'primary',
    size: 'md',
  },
});

export interface ButtonProps
  extends Omit<PressableProps, 'children'>, VariantProps<typeof buttonVariants> {
  label?: string;
  icon?: ReactNode;
  loading?: boolean;
  className?: string;
  labelClassName?: string;
}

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
        buttonVariants({ variant, size }),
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
            <Text className={cn(buttonTextVariants({ variant, size }), labelClassName)}>
              {label}
            </Text>
          ) : null}
        </>
      )}
    </Pressable>
  );
}
