import * as Haptics from 'expo-haptics';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useCallback, useEffect, useMemo } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { formatCents } from '@/domain/shopping/offline';
import { useThemeColors } from '@/lib/theme';

const BAR_MAX_HEIGHT = 56;
const BAR_MIN_NONZERO_HEIGHT = 7;
const BAR_EMPTY_HEIGHT = 3;
const BAR_SPRING = {
  damping: 22,
  stiffness: 260,
  mass: 0.75,
};
const COLOR_TIMING = { duration: 160 };

export interface MonthlyBarBucket {
  offset: number;
  shortLabel: string;
  fullLabel: string;
  yearShort: string;
  showYear: boolean;
  totalCents: number;
}

interface MonthlySpendingBarStripProps {
  buckets: readonly MonthlyBarBucket[];
  selectedOffset: number;
  selectedMonthLabel: string;
  selectedTotalCents: number;
  currency: string;
  locale: string;
  canGoNext: boolean;
  onSelectOffset: (offset: number) => void;
  onStepPrev: () => void;
  onStepNext: () => void;
}

interface MonthBarColumnProps {
  bucket: MonthlyBarBucket;
  maxCents: number;
  selected: boolean;
  formattedAmount: string;
  accentColor: string;
  inactiveBarColor: string;
  inkColor: string;
  inkMutedColor: string;
  reducedMotion: boolean;
  onSelect: () => void;
}

function MonthBarColumn({
  bucket,
  maxCents,
  selected,
  formattedAmount,
  accentColor,
  inactiveBarColor,
  inkColor,
  inkMutedColor,
  reducedMotion,
  onSelect,
}: MonthBarColumnProps) {
  const hasSpend = bucket.totalCents > 0;
  const targetHeight = hasSpend
    ? Math.max(
        BAR_MIN_NONZERO_HEIGHT,
        Math.round((bucket.totalCents / Math.max(maxCents, 1)) * BAR_MAX_HEIGHT),
      )
    : BAR_EMPTY_HEIGHT;

  const barHeight = useSharedValue(targetHeight);
  const selectedProgress = useSharedValue(selected ? 1 : 0);
  const pressScale = useSharedValue(1);

  useEffect(() => {
    barHeight.set(
      reducedMotion
        ? withTiming(targetHeight, { duration: 120 })
        : withSpring(targetHeight, BAR_SPRING),
    );
  }, [barHeight, reducedMotion, targetHeight]);

  useEffect(() => {
    selectedProgress.set(withTiming(selected ? 1 : 0, COLOR_TIMING));
  }, [selected, selectedProgress]);

  const handlePressIn = useCallback(() => {
    pressScale.set(withTiming(0.93, { duration: 85 }));
  }, [pressScale]);

  const handlePressOut = useCallback(() => {
    pressScale.set(withTiming(1, { duration: 130 }));
  }, [pressScale]);

  const barAnimatedStyle = useAnimatedStyle(() => ({
    height: barHeight.value,
    backgroundColor: interpolateColor(
      selectedProgress.value,
      [0, 1],
      [inactiveBarColor, accentColor],
    ),
    opacity: hasSpend ? 1 : selected ? 0.55 : 0.45,
    transform: [{ scale: pressScale.value }],
  }));

  const labelAnimatedStyle = useAnimatedStyle(() => ({
    color: interpolateColor(selectedProgress.value, [0, 1], [inkMutedColor, inkColor]),
  }));

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={`${bucket.fullLabel}, ${formattedAmount}`}
      onPress={onSelect}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      className="flex-1 items-center"
    >
      <View className="h-[60px] w-full items-center justify-end pb-1">
        <Animated.View style={[styles.bar, barAnimatedStyle]} />
      </View>

      <View className="mt-1.5 items-center">
        <Animated.Text
          numberOfLines={1}
          style={labelAnimatedStyle}
          className={selected ? 'text-[11px] font-bold' : 'text-[11px] font-medium'}
        >
          {bucket.shortLabel}
        </Animated.Text>
        {bucket.showYear ? (
          <Text className="text-[9px] font-medium text-ink-muted/70 tabular-nums">
            {bucket.yearShort}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export function MonthlySpendingBarStrip({
  buckets,
  selectedOffset,
  selectedMonthLabel,
  selectedTotalCents,
  currency,
  locale,
  canGoNext,
  onSelectOffset,
  onStepPrev,
  onStepNext,
}: MonthlySpendingBarStripProps) {
  const colors = useThemeColors();
  const reducedMotion = useReducedMotion();

  const { maxCents, averageHeight } = useMemo(() => {
    let max = 0;
    let sum = 0;
    let nonZeroCount = 0;
    for (const bucket of buckets) {
      if (bucket.totalCents > max) max = bucket.totalCents;
      if (bucket.totalCents > 0) {
        sum += bucket.totalCents;
        nonZeroCount += 1;
      }
    }
    const avg = nonZeroCount >= 2 && max > 0 ? sum / nonZeroCount : 0;
    const avgHeight =
      avg > 0 ? Math.max(BAR_MIN_NONZERO_HEIGHT, Math.round((avg / max) * BAR_MAX_HEIGHT)) : 0;
    return { maxCents: max, averageHeight: avgHeight };
  }, [buckets]);

  const handleSelect = useCallback(
    (offset: number) => {
      if (offset === selectedOffset) return;
      if (Platform.OS !== 'web') {
        void Haptics.selectionAsync();
      }
      onSelectOffset(offset);
    },
    [onSelectOffset, selectedOffset],
  );

  const handlePrev = useCallback(() => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    onStepPrev();
  }, [onStepPrev]);

  const handleNext = useCallback(() => {
    if (!canGoNext) return;
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    onStepNext();
  }, [canGoNext, onStepNext]);

  return (
    <View className="gap-3.5">
      {/* Selected month + total header with compact window stepper */}
      <View className="flex-row items-center justify-between gap-3">
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-xs font-medium text-ink-muted">
            {selectedMonthLabel}
          </Text>
          <Text className="mt-0.5 text-2xl font-bold tracking-tight text-ink tabular-nums">
            {formatCents(selectedTotalCents, currency, locale)}
          </Text>
        </View>

        <View className="flex-row items-center rounded-[10px] border border-border/70 bg-surface-muted p-0.5">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={handlePrev}
            hitSlop={6}
            className="h-7 w-8 items-center justify-center rounded-[8px] active:bg-surface"
          >
            <ChevronLeft
              size={16}
              color={colors.inkMuted}
              strokeWidth={2.2}
              style={styles.chevronLeft}
            />
          </Pressable>
          <View className="h-3.5 w-[1px] bg-border" />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            disabled={!canGoNext}
            onPress={handleNext}
            hitSlop={6}
            className={`h-7 w-8 items-center justify-center rounded-[8px] active:bg-surface ${
              canGoNext ? '' : 'opacity-30'
            }`}
          >
            <ChevronRight
              size={16}
              color={colors.inkMuted}
              strokeWidth={2.2}
              style={styles.chevronRight}
            />
          </Pressable>
        </View>
      </View>

      {/* Interactive 6-month bar strip */}
      <View className="relative" accessibilityRole="tablist">
        {averageHeight > 0 ? (
          <View
            pointerEvents="none"
            style={[
              styles.averageLine,
              {
                top: 56 - averageHeight,
                borderColor: colors.border,
              },
            ]}
          />
        ) : null}

        <View pointerEvents="none" style={[styles.baseline, { backgroundColor: colors.border }]} />

        <View className="flex-row items-end gap-1.5">
          {buckets.map((bucket) => (
            <MonthBarColumn
              key={bucket.offset}
              bucket={bucket}
              maxCents={maxCents}
              selected={bucket.offset === selectedOffset}
              formattedAmount={formatCents(bucket.totalCents, currency, locale)}
              accentColor={colors.accent}
              inactiveBarColor={colors.border}
              inkColor={colors.ink}
              inkMutedColor={colors.inkMuted}
              reducedMotion={reducedMotion}
              onSelect={() => handleSelect(bucket.offset)}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    width: 24,
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  baseline: {
    position: 'absolute',
    left: 4,
    right: 4,
    top: 59,
    height: StyleSheet.hairlineWidth,
  },
  averageLine: {
    position: 'absolute',
    left: 4,
    right: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
  },
  chevronLeft: {
    transform: [{ translateX: -1 }],
  },
  chevronRight: {
    transform: [{ translateX: 1 }],
  },
});
