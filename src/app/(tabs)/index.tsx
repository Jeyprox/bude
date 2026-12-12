import { Text, View } from 'react-native';

import { ScreenShell } from '@/components/screen-shell';

export default function ShoppingScreen() {
  return (
    <ScreenShell
      title="Shopping"
      subtitle="Shared grocery list with offline supermarket cache and checkout to expense."
    >
      <View className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <Text className="text-base font-medium text-neutral-900 dark:text-neutral-100">
          Phase 2: Shopping List
        </Text>
        <Text className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Category/store tags, item catalog autocomplete, MMKV offline check-offs, and one-tap
          Checkout to Expense.
        </Text>
      </View>
    </ScreenShell>
  );
}
