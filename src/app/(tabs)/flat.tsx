import { Text, View } from 'react-native';

import { ScreenShell } from '@/components/screen-shell';

export default function FlatScreen() {
  return (
    <ScreenShell title="Flat" subtitle="Roommates, 6-character invite code, and Away Mode.">
      <View className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <Text className="text-base font-medium text-neutral-900 dark:text-neutral-100">
          Phase 1: Auth & Flat Settings
        </Text>
        <Text className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Convex Auth (Email OTP / Password), invite codes, and per-member Away Mode.
        </Text>
      </View>
    </ScreenShell>
  );
}
