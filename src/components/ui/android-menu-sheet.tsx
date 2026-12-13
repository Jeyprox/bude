import { Host, ModalBottomSheet, RNHostView } from '@expo/ui/jetpack-compose';
import * as Haptics from 'expo-haptics';
import { Check } from 'lucide-react-native';
import { Modal, Platform, Pressable, Text, View, useColorScheme } from 'react-native';

import { useThemeColors } from '@/lib/theme';

export interface AndroidMenuOption {
  label: string;
  selected?: boolean;
  destructive?: boolean;
  onPress: () => void;
}

interface AndroidMenuSheetProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  options: readonly AndroidMenuOption[];
  onClose: () => void;
}

export function AndroidMenuSheet({
  visible,
  title,
  subtitle,
  options,
  onClose,
}: AndroidMenuSheetProps) {
  const colors = useThemeColors();
  const colorScheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  if (!visible) {
    return null;
  }

  const menuContent = (
    <View className="px-5 pt-1 pb-5">
      <Text className="px-1 text-base font-semibold text-ink">{title}</Text>
      {subtitle ? <Text className="mt-1 px-1 text-sm text-ink-muted">{subtitle}</Text> : null}

      <View className="mt-3 overflow-hidden rounded-2xl bg-surface">
        {options.map((option, idx) => (
          <Pressable
            key={option.label}
            accessibilityRole="button"
            accessibilityState={{ selected: option.selected }}
            onPress={() => {
              void Haptics.selectionAsync();
              onClose();
              option.onPress();
            }}
            className={`flex-row items-center justify-between px-4 py-3.5 active:bg-surface-muted ${
              idx > 0 ? 'border-t border-border' : ''
            }`}
          >
            <Text
              className={`text-[15px] ${
                option.destructive
                  ? 'font-medium text-danger'
                  : option.selected
                    ? 'font-semibold text-accent'
                    : 'font-medium text-ink'
              }`}
            >
              {option.label}
            </Text>
            {option.selected ? <Check size={17} color={colors.accent} strokeWidth={2.5} /> : null}
          </Pressable>
        ))}
      </View>
    </View>
  );

  if (Platform.OS === 'android') {
    return (
      <Host colorScheme={colorScheme}>
        <ModalBottomSheet
          onDismissRequest={onClose}
          skipPartiallyExpanded
          showDragHandle
          sheetGesturesEnabled
          containerColor={colors.canvas}
          contentColor={colors.ink}
        >
          <RNHostView matchContents={{ vertical: true }}>{menuContent}</RNHostView>
        </ModalBottomSheet>
      </Host>
    );
  }

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss menu"
        onPress={onClose}
        className="flex-1 justify-end bg-black/40"
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          className="rounded-t-3xl bg-canvas pt-3 pb-safe"
        >
          <View className="mb-2 items-center">
            <View className="h-1 w-9 rounded-full bg-border" />
          </View>
          {menuContent}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
