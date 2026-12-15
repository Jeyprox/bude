import '../global.css';

import { useConvexAuth, useQuery } from 'convex/react';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Text, View, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaListener, SafeAreaProvider } from 'react-native-safe-area-context';
import { Uniwind } from 'uniwind';

import { ToastProvider } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { usePushNotifications } from '@/features/notifications/use-push-notifications';
import { initI18n } from '@/i18n';
import { ConvexAppProvider, convex } from '@/lib/convex';

initI18n();
void SplashScreen.preventAutoHideAsync();

const ROOT_FLEX_STYLE = { flex: 1 } as const;

function AppNavigator() {
  const { isLoading: isAuthLoading, isAuthenticated } = useConvexAuth();
  const myFlat = useQuery(api.flats.getMyFlat, isAuthenticated ? {} : 'skip');
  const hasFlat = isAuthenticated && myFlat !== null && myFlat !== undefined;
  const isBootstrapping = isAuthLoading || (isAuthenticated && myFlat === undefined);

  usePushNotifications(hasFlat);

  useEffect(() => {
    if (!isBootstrapping) {
      void SplashScreen.hideAsync();
    }
  }, [isBootstrapping]);

  if (isBootstrapping) {
    return null;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!isAuthenticated}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={isAuthenticated && !hasFlat}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={hasFlat}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="checkout-expense"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.66, 1.0],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="chore-form"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.64, 1.0],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="expense-form"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.74, 1.0],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="recurring-expense-form"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.76, 1.0],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="settle-up"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.42, 1.0],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="shopping-item-form"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.72, 1.0],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="shopping-prices"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.8, 1.0],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="pinboard-form"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.66, 1.0],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="invite-flat"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.46],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="automations"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.76, 1.0],
            sheetGrabberVisible: true,
          }}
        />
      </Stack.Protected>
    </Stack>
  );
}

function MissingConvexBanner() {
  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);

  return (
    <View className="flex-1 items-center justify-center bg-neutral-50 px-6 pt-safe dark:bg-neutral-950">
      <Text className="text-center text-xl font-semibold text-neutral-900 dark:text-neutral-50">
        Convex URL not configured
      </Text>
      <Text className="mt-2 text-center text-sm text-neutral-500 dark:text-neutral-400">
        Run `pnpm convex:dev` to generate `.env.local` with EXPO_PUBLIC_CONVEX_URL, then restart
        Metro.
      </Text>
    </View>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();

  return (
    <GestureHandlerRootView style={ROOT_FLEX_STYLE}>
      <SafeAreaProvider>
        <SafeAreaListener
          onChange={({ insets }) => {
            Uniwind.updateInsets(insets);
          }}
        >
          <KeyboardProvider>
            <ConvexAppProvider>
              <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
                <ToastProvider>
                  <StatusBar style="auto" />
                  {convex ? <AppNavigator /> : <MissingConvexBanner />}
                </ToastProvider>
              </ThemeProvider>
            </ConvexAppProvider>
          </KeyboardProvider>
        </SafeAreaListener>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
