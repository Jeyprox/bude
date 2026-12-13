import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import { Check, X } from 'lucide-react-native';
import { ActivityIndicator, Platform, Pressable, Text, View, useColorScheme } from 'react-native';

import { useThemeColors } from '@/lib/theme';

interface SheetHeaderProps {
  title: string;
  onSave?: () => void;
  canSave?: boolean;
  saving?: boolean;
  onClose?: () => void;
  saveLabel?: string;
}

export function SheetHeader({
  title,
  onSave,
  canSave = false,
  saving = false,
  onClose,
  saveLabel = 'Save',
}: SheetHeaderProps) {
  const colors = useThemeColors();
  const isDark = useColorScheme() === 'dark';
  const useGlass = Platform.OS === 'ios' && isLiquidGlassAvailable();
  const saveActive = canSave && !saving;

  const neutralTint = isDark ? 'rgba(36, 39, 33, 0.5)' : 'rgba(255, 255, 255, 0.7)';

  const closeButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Close"
      disabled={saving}
      onPress={onClose ?? (() => router.back())}
      hitSlop={8}
      className="h-11 w-11 items-center justify-center rounded-full active:opacity-70"
      style={useGlass ? undefined : { backgroundColor: colors.surfaceMuted }}
    >
      <X size={21} color={colors.ink} strokeWidth={2.25} />
    </Pressable>
  );

  const saveButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={saveLabel}
      disabled={!saveActive}
      onPress={onSave}
      hitSlop={8}
      style={
        useGlass
          ? undefined
          : {
              backgroundColor: saveActive ? colors.accent : colors.surfaceMuted,
            }
      }
      className="h-11 w-11 items-center justify-center rounded-full active:opacity-80"
    >
      {saving ? (
        <ActivityIndicator size="small" color="#ffffff" />
      ) : (
        <Check size={21} color={saveActive ? '#ffffff' : colors.inkMuted} strokeWidth={2.6} />
      )}
    </Pressable>
  );

  return (
    <View className="flex-row items-center justify-between px-4 pt-3.5 pb-3">
      {useGlass ? (
        <GlassView
          glassEffectStyle="regular"
          isInteractive
          tintColor={neutralTint}
          style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden' }}
        >
          {closeButton}
        </GlassView>
      ) : (
        closeButton
      )}

      <Text
        numberOfLines={1}
        className="flex-1 px-3 text-center text-[17px] font-semibold tracking-tight text-ink"
      >
        {title}
      </Text>

      {onSave ? (
        useGlass ? (
          <GlassView
            glassEffectStyle="regular"
            isInteractive={saveActive}
            tintColor={saveActive ? colors.accent : neutralTint}
            style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden' }}
          >
            {saveButton}
          </GlassView>
        ) : (
          saveButton
        )
      ) : (
        <View className="h-11 w-11" />
      )}
    </View>
  );
}
