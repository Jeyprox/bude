import * as Haptics from 'expo-haptics';
import { ChevronsUpDown } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';

import { useThemeColors } from '@/lib/theme';

import { AndroidMenuSheet } from './android-menu-sheet';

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

export function NativeMenuPicker({
  title,
  value,
  options,
  onChange,
  disabled = false,
}: NativeMenuPickerProps) {
  const colors = useThemeColors();
  const [open, setOpen] = useState(false);

  const activeLabel = options.find((opt) => opt.value === value)?.label ?? value;

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${activeLabel}`}
        disabled={disabled}
        onPress={() => {
          void Haptics.selectionAsync();
          setOpen(true);
        }}
        hitSlop={6}
        className="flex-row items-center gap-1 rounded-lg px-2 py-1 active:bg-surface-muted"
      >
        <Text className="text-[15px] font-medium text-accent">{activeLabel}</Text>
        <ChevronsUpDown size={14} color={colors.accent} strokeWidth={2.2} />
      </Pressable>

      <AndroidMenuSheet
        visible={open}
        title={title}
        options={options.map((opt) => ({
          label: opt.label,
          selected: opt.value === value,
          onPress: () => onChange(opt.value),
        }))}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
