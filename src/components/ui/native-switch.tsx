import { Switch } from 'react-native';

import { useThemeColors } from '@/lib/theme';

export interface NativeSwitchProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}

export function NativeSwitch({ value, onValueChange, disabled = false }: NativeSwitchProps) {
  const colors = useThemeColors();

  return (
    <Switch
      value={value}
      disabled={disabled}
      trackColor={{ false: colors.surfaceMuted, true: colors.accent }}
      thumbColor="#ffffff"
      onValueChange={onValueChange}
    />
  );
}
