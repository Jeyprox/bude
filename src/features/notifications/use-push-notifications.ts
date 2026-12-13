import { useMutation } from 'convex/react';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { api } from '@/convex/_generated/api';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

let activeDevicePushToken: string | null = null;

export function getActiveDevicePushToken(): string | null {
  return activeDevicePushToken;
}

export function clearActiveDevicePushToken(): void {
  activeDevicePushToken = null;
}

export interface PushRegistrationResult {
  status: 'granted' | 'denied' | 'undetermined' | 'simulator' | 'unavailable';
  token?: string;
  reason?: string;
}

const ALLOWED_NOTIFICATION_ROUTES = new Set<string>([
  '/(tabs)/(shopping)',
  '/(tabs)/(chores)',
  '/(tabs)/(finances)',
  '/(tabs)/(flat)',
]);

export async function requestDevicePushTokenAsync(
  promptForPermission: boolean,
): Promise<PushRegistrationResult> {
  if (Platform.OS === 'web') {
    return { status: 'unavailable', reason: 'Push notifications are only available on mobile.' };
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Flat updates',
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 200, 150, 200],
      lightColor: '#4f6234',
    });
  }

  if (!Device.isDevice) {
    return {
      status: 'simulator',
      reason: 'Push notifications require a physical phone.',
    };
  }

  const existing = await Notifications.getPermissionsAsync();
  let finalStatus = existing.status;

  if (finalStatus !== 'granted') {
    if (!promptForPermission) {
      return { status: finalStatus === 'denied' ? 'denied' : 'undetermined' };
    }
    const requested = await Notifications.requestPermissionsAsync();
    finalStatus = requested.status;
  }

  if (finalStatus !== 'granted') {
    return {
      status: 'denied',
      reason: 'Enable notifications in your phone Settings to get chore and expense alerts.',
    };
  }

  const projectId =
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
    Constants.easConfig?.projectId;

  if (!projectId) {
    return {
      status: 'unavailable',
      reason: 'EAS projectId is missing in app.json.',
    };
  }

  try {
    const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
    activeDevicePushToken = tokenResponse.data;
    return {
      status: 'granted',
      token: tokenResponse.data,
    };
  } catch {
    return {
      status: 'unavailable',
      reason:
        Platform.OS === 'ios'
          ? 'iOS push requires an Apple Developer signed build (TestFlight / dev build).'
          : 'Could not obtain a push token on this device.',
    };
  }
}

export function usePushNotifications(enabled: boolean) {
  const registerPushToken = useMutation(api.notifications.registerPushToken);
  const attemptedRef = useRef(false);

  // Silently register this device when already permitted
  useEffect(() => {
    if (!enabled) {
      attemptedRef.current = false;
      return;
    }
    if (attemptedRef.current) {
      return;
    }
    attemptedRef.current = true;

    void (async () => {
      const result = await requestDevicePushTokenAsync(false);
      if (result.status === 'granted' && result.token) {
        try {
          await registerPushToken({ token: result.token });
        } catch {
          // Best-effort registration; user can re-enable from Flat settings.
        }
      }
    })();
  }, [enabled, registerPushToken]);

  // Deep-link when the user taps a push notification
  useEffect(() => {
    if (!enabled || Platform.OS === 'web') {
      return;
    }

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const route = response.notification.request.content.data?.route;
      if (typeof route === 'string' && ALLOWED_NOTIFICATION_ROUTES.has(route)) {
        router.push(route as '/(tabs)/(chores)' | '/(tabs)/(finances)');
      }
    });

    return () => {
      subscription.remove();
    };
  }, [enabled]);
}
