import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import { Check, X } from 'lucide-react-native';
import { ActivityIndicator, Platform, Pressable, Text, View, useColorScheme } from 'react-native';

import { useThemeColors } from '@/lib/theme';

interface SheetHeaderProps {
  title: string;
  onSave: () => void;
  canSave: boolean;
  saving?: boolean;
  onClose?: () => void;
  saveLabel?: string;
}

export function SheetHeader({
  title,
  onSave,
  canSave,
  saving = false,
  onClose,
  saveLabel = 'Save',
}: SheetHeaderProps) {
  const colors = useThemeColors();
  const isDark = useColorScheme() === 'dark';
  const useGlass = Platform.OS === 'ios' && isLiquidGlassAvailable();
  const saveActive = canSave && !saving;

  const closeButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Close"
      disabled={saving}
      onPress={onClose ?? (() => router.back())}
      hitSlop={8}
      className="h-9 w-9 items-center justify-center rounded-full active:opacity-70"
      style={useGlass ? undefined : { backgroundColor: colors.surfaceMuted }}
    >
      <X size={18} color={colors.ink} strokeWidth={2.25} />
    </Pressable>
  );

  return (
    <View className="flex-row items-center justify-between px-5 pt-4 pb-3">
      {useGlass ? (
        <GlassView
          glassEffectStyle="regular"
          isInteractive
          tintColor={isDark ? 'rgba(36, 39, 33, 0.5)' : 'rgba(255, 255, 255, 0.7)'}
          style={{ width: 36, height: 36, borderRadius: 18, overflow: 'hidden' }}
        >
          {closeButton}
        </GlassView>
      ) : (
        closeButton
      )}

      <Text className="flex-1 px-3 text-center text-[17px] font-semibold tracking-tight text-ink">
        {title}
      </Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={saveLabel}
        disabled={!saveActive}
        onPress={onSave}
        hitSlop={8}
        style={{
          backgroundColor: saveActive ? colors.accent : colors.surfaceMuted,
        }}
        className="h-9 w-9 items-center justify-center rounded-full active:opacity-80"
      >
        {saving ? (
          <ActivityIndicator size="small" color="#ffffff" />
        ) : (
          <Check size={18} color={saveActive ? '#ffffff' : colors.inkMuted} strokeWidth={2.6} />
        )}
      </Pressable>
    </View>
  );
}
