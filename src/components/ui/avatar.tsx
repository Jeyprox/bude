import { Text, View } from 'react-native';

import { cn } from '@/lib/cn';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface AvatarProps {
  name?: string;
  username: string;
  color: string;
  size?: AvatarSize;
  className?: string;
}

const SIZE_CLASSES: Record<AvatarSize, { box: string; text: string }> = {
  xs: { box: 'h-[18px] w-[18px]', text: 'text-[9px]' },
  sm: { box: 'h-7 w-7', text: 'text-[11px]' },
  md: { box: 'h-10 w-10', text: 'text-sm' },
  lg: { box: 'h-12 w-12', text: 'text-base' },
  xl: { box: 'h-[70px] w-[70px]', text: 'text-2xl' },
};

function getInitials(name: string | undefined, username: string): string {
  const source = (name?.trim() || username).replace(/^@+/, '');
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function Avatar({ name, username, color, size = 'md', className }: AvatarProps) {
  const styles = SIZE_CLASSES[size];
  return (
    <View
      style={{ backgroundColor: color }}
      className={cn('items-center justify-center rounded-full', styles.box, className)}
    >
      <Text className={cn('font-bold text-white', styles.text)}>{getInitials(name, username)}</Text>
    </View>
  );
}
