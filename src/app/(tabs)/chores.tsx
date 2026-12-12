import { Text, View } from 'react-native';

import { ScreenShell } from '@/components/screen-shell';

export default function ChoresScreen() {
  return (
    <ScreenShell title="Chores" subtitle="Points, fairness balance, and recurring cleaning tasks.">
      <View className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <Text className="text-base font-medium text-neutral-900 dark:text-neutral-100">
          Phase 3: Chores & Fairness
        </Text>
        <Text className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Claim and complete tasks for points, nudge roommates, and pause expectations in Away Mode.
        </Text>
      </View>
    </ScreenShell>
  );
}
