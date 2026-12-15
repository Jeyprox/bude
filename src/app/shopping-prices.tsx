import { useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { ChevronDown, Search, Tag } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Card, Input, SheetContainer, SheetHeader } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { formatCents } from '@/domain/shopping/offline';
import { PriceHistorySection } from '@/features/shopping/price-history-section';
import { useThemeColors } from '@/lib/theme';

export default function ShoppingPricesModal() {
  const colors = useThemeColors();
  const { i18n } = useTranslation();
  const locale = i18n.language;

  const myFlat = useQuery(api.flats.getMyFlat);
  const flatId = myFlat?.flat.id;
  const catalog = useQuery(api.shopping.listCatalog, flatId ? { flatId } : 'skip');

  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<Id<'itemCatalog'> | null>(null);

  const filteredCatalog = useMemo(() => {
    const entries = catalog ?? [];
    const q = searchQuery.trim().toLowerCase();
    const matched =
      q.length === 0
        ? entries
        : entries.filter(
            (entry) =>
              entry.displayName.toLowerCase().includes(q) ||
              entry.defaultStore?.toLowerCase().includes(q) ||
              entry.lastPriceStore?.toLowerCase().includes(q),
          );

    // Show items with remembered prices first, then by useCount
    return [...matched].sort((a, b) => {
      const aHasPrice = a.lastPriceCents !== undefined ? 1 : 0;
      const bHasPrice = b.lastPriceCents !== undefined ? 1 : 0;
      if (aHasPrice !== bHasPrice) {
        return bHasPrice - aHasPrice;
      }
      return b.useCount - a.useCount;
    });
  }, [catalog, searchQuery]);

  if (myFlat === undefined || catalog === undefined) {
    return (
      <SheetContainer>
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" />
        </View>
      </SheetContainer>
    );
  }

  if (myFlat === null || !flatId) {
    return null;
  }

  const currency = myFlat.flat.currency;

  return (
    <SheetContainer>
      <SheetHeader title="Catalog & Prices" />
      <View className="flex-1 overflow-hidden">
        <KeyboardAwareScrollView
          className="flex-1"
          bottomOffset={24}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 8,
            paddingBottom: 40,
            gap: 14,
          }}
        >
          <View className="flex-row items-center gap-2 rounded-xl border border-border bg-surface px-3">
            <Search size={16} color={colors.inkMuted} strokeWidth={2} />
            <Input
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search remembered items or stores…"
              className="flex-1 border-0 bg-transparent px-0"
            />
          </View>

          {filteredCatalog.length === 0 ? (
            <Card className="items-center gap-2 py-8">
              <Tag size={24} color={colors.inkMuted} strokeWidth={1.8} />
              <Text className="text-sm font-medium text-ink">No matching items yet</Text>
              <Text className="text-center text-xs text-ink-muted">
                Items you add to the shopping list and prices you enter appear here automatically.
              </Text>
            </Card>
          ) : (
            <View className="gap-2.5">
              {filteredCatalog.map((entry) => {
                const isExpanded = expandedId === entry.id;
                const storeLabel = entry.lastPriceStore ?? entry.defaultStore;
                return (
                  <Card key={entry.id} padded={false} className="overflow-hidden">
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setExpandedId(isExpanded ? null : entry.id);
                      }}
                      className="flex-row items-center justify-between gap-3 px-4 py-3 active:bg-surface-muted/40"
                    >
                      <View className="min-w-0 flex-1">
                        <Text className="text-[15px] font-medium text-ink" numberOfLines={1}>
                          {entry.displayName}
                        </Text>
                        <Text className="text-xs text-ink-muted" numberOfLines={1}>
                          {[storeLabel, `Bought ${entry.useCount}×`].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                      <View className="flex-row items-center gap-2">
                        {entry.lastPriceCents !== undefined ? (
                          <Text className="text-sm font-semibold text-ink tabular-nums">
                            {formatCents(entry.lastPriceCents, currency, locale)}
                          </Text>
                        ) : (
                          <Text className="text-xs text-ink-muted">No price</Text>
                        )}
                        <ChevronDown
                          size={16}
                          color={colors.inkMuted}
                          style={{ transform: [{ rotate: isExpanded ? '180deg' : '0deg' }] }}
                        />
                      </View>
                    </Pressable>

                    {isExpanded ? (
                      <View className="border-t border-border/60 bg-surface-muted/20 p-3">
                        {entry.lastPriceCents !== undefined ? (
                          <PriceHistorySection
                            flatId={flatId}
                            currency={currency}
                            catalogItemId={entry.id}
                          />
                        ) : (
                          <Text className="px-1 py-2 text-xs text-ink-muted">
                            No prices recorded yet. Enter a price on this item or during Checkout to
                            start tracking history.
                          </Text>
                        )}
                      </View>
                    ) : null}
                  </Card>
                );
              })}
            </View>
          )}
        </KeyboardAwareScrollView>
      </View>
    </SheetContainer>
  );
}
