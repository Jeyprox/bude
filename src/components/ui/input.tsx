import { TextInput } from 'react-native';
import type { TextInputProps } from 'react-native';

import { cn } from '@/lib/cn';

export function Input({ className, placeholderTextColor = '#9ca3af', ...props }: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor={placeholderTextColor}
      className={cn(
        'rounded-xl border border-border bg-surface-muted px-4 py-3 text-base text-ink',
        className,
      )}
      {...props}
    />
  );
}
