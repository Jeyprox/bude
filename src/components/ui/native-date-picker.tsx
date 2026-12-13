import { DatePickerDialog, Host } from '@expo/ui/jetpack-compose';
import * as Haptics from 'expo-haptics';
import { Calendar } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Pressable, Text } from 'react-native';

import { useThemeColors } from '@/lib/theme';

export interface NativeDatePickerProps {
  value: Date;
  onChange: (date: Date) => void;
  maxDate?: Date;
  disabled?: boolean;
}

export function NativeDatePicker({
  value,
  onChange,
  maxDate,
  disabled = false,
}: NativeDatePickerProps) {
  const colors = useThemeColors();
  const [open, setOpen] = useState(false);

  const label = value.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Pick date, currently ${label}`}
        disabled={disabled}
        onPress={() => {
          void Haptics.selectionAsync();
          setOpen(true);
        }}
        className="flex-row items-center gap-2 rounded-xl bg-surface-muted px-3 py-2 active:opacity-75"
      >
        <Calendar size={15} color={colors.accent} strokeWidth={2} />
        <Text className="text-sm font-semibold text-ink tabular-nums">{label}</Text>
      </Pressable>

      {open && Platform.OS === 'android' ? (
        <Host matchContents>
          <DatePickerDialog
            initialDate={value.toISOString()}
            color={colors.accent}
            selectableDates={maxDate ? { end: maxDate } : undefined}
            onDateSelected={(next) => {
              setOpen(false);
              onChange(next);
            }}
            onDismissRequest={() => setOpen(false)}
          />
        </Host>
      ) : null}
    </>
  );
}
