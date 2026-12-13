import { DatePicker, Host } from '@expo/ui/swift-ui';
import { datePickerStyle } from '@expo/ui/swift-ui/modifiers';
import * as Haptics from 'expo-haptics';
import { useColorScheme } from 'react-native';

import { useThemeColors } from '@/lib/theme';

export interface NativeDatePickerProps {
  value: Date;
  onChange: (date: Date) => void;
  maxDate?: Date;
  disabled?: boolean;
}

export function NativeDatePicker({ value, onChange, maxDate }: NativeDatePickerProps) {
  const colors = useThemeColors();
  const colorScheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  return (
    <Host matchContents colorScheme={colorScheme} seedColor={colors.accent} alignment="trailing">
      <DatePicker
        selection={value}
        displayedComponents={['date']}
        range={maxDate ? { end: maxDate } : undefined}
        modifiers={[datePickerStyle('compact')]}
        onDateChange={(next) => {
          void Haptics.selectionAsync();
          onChange(next);
        }}
      />
    </Host>
  );
}
