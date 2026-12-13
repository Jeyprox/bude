import { Host, Toggle } from '@expo/ui/swift-ui';
import { disabled as disabledMod, labelsHidden } from '@expo/ui/swift-ui/modifiers';
import { useColorScheme } from 'react-native';

import { useThemeColors } from '@/lib/theme';

export interface NativeSwitchProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}

export function NativeSwitch({ value, onValueChange, disabled = false }: NativeSwitchProps) {
  const colors = useThemeColors();
  const colorScheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  return (
    <Host matchContents colorScheme={colorScheme} seedColor={colors.accent}>
      <Toggle
        isOn={value}
        onIsOnChange={onValueChange}
        modifiers={disabled ? [labelsHidden(), disabledMod(true)] : [labelsHidden()]}
      />
    </Host>
  );
}
