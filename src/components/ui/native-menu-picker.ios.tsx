import { Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { labelsHidden, pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import * as Haptics from 'expo-haptics';
import { useColorScheme } from 'react-native';

import { useThemeColors } from '@/lib/theme';

export interface NativeMenuPickerOption {
  value: string;
  label: string;
}

export interface NativeMenuPickerProps {
  title: string;
  value: string;
  options: readonly NativeMenuPickerOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function NativeMenuPicker({ title, value, options, onChange }: NativeMenuPickerProps) {
  const colors = useThemeColors();
  const colorScheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  return (
    <Host matchContents colorScheme={colorScheme} seedColor={colors.accent} alignment="trailing">
      <Picker
        label={title}
        selection={value}
        modifiers={[pickerStyle('menu'), labelsHidden()]}
        onSelectionChange={(next) => {
          if (typeof next === 'string' && next !== value) {
            void Haptics.selectionAsync();
            onChange(next);
          }
        }}
      >
        {options.map((option) => (
          <SwiftText key={option.value} modifiers={[tag(option.value)]}>
            {option.label}
          </SwiftText>
        ))}
      </Picker>
    </Host>
  );
}
