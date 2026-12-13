import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { useThemeColors } from '@/lib/theme';

export function TabStack() {
  const colors = useThemeColors();
  const isIOS = Platform.OS === 'ios';

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerLargeTitleEnabled: isIOS,
        headerTransparent: isIOS,
        headerShadowVisible: false,
        headerLargeTitleShadowVisible: false,
        headerStyle: isIOS ? undefined : { backgroundColor: colors.canvas },
        headerTintColor: colors.accent,
        headerTitleStyle: {
          color: colors.ink,
          fontWeight: '700',
        },
        headerLargeTitleStyle: {
          color: colors.ink,
          fontWeight: '700',
        },
        contentStyle: { backgroundColor: colors.canvas },
      }}
    />
  );
}
