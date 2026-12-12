import { Text, View } from 'react-native';

import { ScreenShell } from '@/components/screen-shell';

export default function FinancesScreen() {
  return (
    <ScreenShell
      title="Finances"
      subtitle="Equal & custom splits, simplified debts, and recurring bills."
    >
      <View className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <Text className="text-base font-medium text-neutral-900 dark:text-neutral-100">
          Phase 4: Shared Finances
        </Text>
        <Text className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Integer-cents ledger, one-tap Settle Up, and automated recurring rent & utilities.
        </Text>
      </View>
    </ScreenShell>
  );
}
