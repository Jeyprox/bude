import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { Trash2, TrendingDown, TrendingUp } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { Card, Chip, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { formatCents } from '@/domain/shopping/offline';
import {
  computePriceTrendPercent,
  summarizeStorePrices,
} from '@/domain/shopping/pricing';
import { useThemeColors } from '@/lib/theme';

const ALL_STORES = '__all__';

function formatShortDate(timestamp: number, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(
      new Date(timestamp),
    );
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}

export function PriceHistorySection({
  flatId,
  currency,
  catalogItemId,
  itemName,
}: {
  flatId: Id<'flats'>;
  currency: string;
  catalogItemId?: Id<'itemCatalog'>;
  itemName?: string;
}) {
  const colors = useThemeColors();
  const { i18n } = useTranslation();
  const locale = i18n.language;

  const history = useQuery(
    api.shopping.getItemPriceHistory,
    catalogItemId || itemName
      ? { flatId, catalogItemId, itemName }
      : 'skip',
  );
  const deleteObservation = useMutation(api.shopping.deletePriceObservation);

  const [storeFilter, setStoreFilter] = useState<string>(ALL_STORES);

  const observations = useMemo(() => history?.observations ?? [], [history?.observations]);

  const storeSummaries = useMemo(() => summarizeStorePrices(observations), [observations]);

  const storeChoices = useMemo(() => {
    const names = storeSummaries
      .map((s) => s.store)
      .filter((s): s is string => Boolean(s));
    return Array.from(new Set(names));
  }, [storeSummaries]);

  const filteredObservations = useMemo(() => {
    if (storeFilter === ALL_STORES) {
      return observations;
    }
    return observations.filter(
      (obs) => obs.store?.trim().toLowerCase() === storeFilter.toLowerCase(),
    );
  }, [observations, storeFilter]);

  const trendPercent = useMemo(
    () => computePriceTrendPercent(filteredObservations),
    [filteredObservations],
  );

  // Chronological (oldest -> newest) for the sparkline
  const chartPoints = useMemo(
    () => [...filteredObservations].slice(0, 12).reverse(),
    [filteredObservations],
  );

  if (history === undefined || observations.length === 0) {
    return null;
  }

  const prices = chartPoints.map((p) => p.priceCents);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const priceRange = Math.max(1, maxPrice - minPrice);

  async function handleDelete(observationId: Id<'itemPriceHistory'>) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await deleteObservation({ observationId });
  }

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between px-1">
        <SectionLabel>Price history</SectionLabel>
        {trendPercent !== null && trendPercent !== 0 ? (
          <View className="flex-row items-center gap-1">
            {trendPercent > 0 ? (
              <TrendingUp size={13} color={colors.danger} strokeWidth={2.2} />
            ) : (
              <TrendingDown size={13} color={colors.accent} strokeWidth={2.2} />
            )}
            <Text
              className={`text-xs font-semibold tabular-nums ${
                trendPercent > 0 ? 'text-danger' : 'text-accent'
              }`}
            >
              {trendPercent > 0 ? `+${trendPercent}%` : `${trendPercent}%`}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Store Comparison */}
      {storeSummaries.length > 0 ? (
        <Card padded={false} className="overflow-hidden">
          {storeSummaries.map((entry, idx) => (
            <View
              key={entry.store ?? '__unspecified__'}
              className={`flex-row items-center justify-between px-4 py-2.5 ${
                idx > 0 ? 'border-t border-border/60' : ''
              }`}
            >
              <View className="flex-row items-center gap-2">
                <Text className="text-[14px] font-medium text-ink">
                  {entry.store ?? 'No store'}
                </Text>
                {entry.isCheapest ? (
                  <View className="rounded-full bg-accent-soft px-2 py-0.5">
                    <Text className="text-[11px] font-semibold text-accent">Cheapest</Text>
                  </View>
                ) : null}
              </View>
              <View className="items-end">
                <Text className="text-[14px] font-semibold text-ink tabular-nums">
                  {formatCents(entry.latestPriceCents, currency, locale)}
                </Text>
                <Text className="text-[11px] text-ink-muted tabular-nums">
                  {entry.deltaVsCheapestCents > 0
                    ? `+${formatCents(entry.deltaVsCheapestCents, currency, locale)} · `
                    : ''}
                  {formatShortDate(entry.latestRecordedAt, locale)}
                </Text>
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      {/* Store Filter Chips (when 2+ stores exist) */}
      {storeChoices.length >= 2 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          <Chip
            label="All stores"
            selected={storeFilter === ALL_STORES}
            onPress={() => setStoreFilter(ALL_STORES)}
          />
          {storeChoices.map((store) => (
            <Chip
              key={store}
              label={store}
              selected={storeFilter === store}
              onPress={() => setStoreFilter(store)}
            />
          ))}
        </ScrollView>
      ) : null}

      {/* Lightweight Trend Bar Sparkline (when 2+ points exist) */}
      {chartPoints.length >= 2 ? (
        <Card className="gap-2">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-medium text-ink-muted">
              {formatCents(minPrice, currency, locale)} – {formatCents(maxPrice, currency, locale)}
            </Text>
            <Text className="text-xs text-ink-muted">
              Last {chartPoints.length} entries
            </Text>
          </View>
          <View className="h-14 flex-row items-end gap-1.5 pt-2">
            {chartPoints.map((point, index) => {
              const ratio = maxPrice === minPrice ? 0.65 : (point.priceCents - minPrice) / priceRange;
              const barHeight = Math.max(8, Math.round(10 + ratio * 38));
              const isLatest = index === chartPoints.length - 1;
              return (
                <View key={point.id} className="flex-1 items-center justify-end">
                  <View
                    style={{ height: barHeight }}
                    className={`w-full max-w-[18px] rounded-t-md ${
                      isLatest ? 'bg-accent' : 'bg-accent/35'
                    }`}
                  />
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}

      {/* Recent Observations Log */}
      <Card padded={false} className="overflow-hidden">
        {filteredObservations.slice(0, 8).map((obs, idx) => (
          <View
            key={obs.id}
            className={`flex-row items-center justify-between px-4 py-2.5 ${
              idx > 0 ? 'border-t border-border/60' : ''
            }`}
          >
            <View className="min-w-0 flex-1">
              <Text className="text-[13px] font-medium text-ink tabular-nums">
                {formatCents(obs.priceCents, currency, locale)}
                {obs.store ? ` · ${obs.store}` : ''}
              </Text>
              <Text className="text-[11px] text-ink-muted">
                {[formatShortDate(obs.recordedAt, locale), obs.quantity]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete price entry"
              onPress={() => void handleDelete(obs.id)}
              className="h-8 w-8 items-center justify-center rounded-lg active:bg-surface-muted"
            >
              <Trash2 size={14} color={colors.inkMuted} strokeWidth={2} />
            </Pressable>
          </View>
        ))}
      </Card>
    </View>
  );
}
