import { ScrollView, Text } from 'react-native';

import { ScreenShell } from '@/components/screen-shell';
import { Card } from '@/components/ui';

export default function FinancesScreen() {
  return (
    <ScreenShell title="Finances">
      <ScrollView
        className="flex-1 bg-canvas"
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 }}
      >
        <Card>
          <Text className="text-base font-semibold text-ink">Phase 4: Shared Finances</Text>
          <Text className="mt-1 text-sm text-ink-muted">
            Integer-cents ledger, equal and custom splits, one-tap Settle Up, and automated
            recurring rent and utilities.
          </Text>
        </Card>
      </ScrollView>
    </ScreenShell>
  );
}
