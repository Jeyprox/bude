import { TextInput } from 'react-native';
import type { TextInputProps } from 'react-native';

import { cn } from '@/lib/cn';

export function Input({ className, placeholderTextColor = '#8f9692', ...props }: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor={placeholderTextColor}
      className={cn('rounded-xl bg-surface-muted px-3.5 py-3 text-[16px] text-ink', className)}
      {...props}
    />
  );
}
