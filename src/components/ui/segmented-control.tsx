import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
  useColorScheme,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { cn } from '@/lib/cn';
import { useThemeColors } from '@/lib/theme';

const INDICATOR_SPRING = {
  damping: 24,
  stiffness: 320,
  mass: 0.75,
};
const COLOR_TIMING = { duration: 160 };
const REDUCED_TIMING = { duration: 120 };

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

interface SegmentedTabProps {
  label: string;
  active: boolean;
  showFallbackPill: boolean;
  inkColor: string;
  inkMutedColor: string;
  onPress: () => void;
}

function SegmentedTab({
  label,
  active,
  showFallbackPill,
  inkColor,
  inkMutedColor,
  onPress,
}: SegmentedTabProps) {
  const activeProgress = useSharedValue(active ? 1 : 0);
  const pressScale = useSharedValue(1);

  useEffect(() => {
    activeProgress.set(withTiming(active ? 1 : 0, COLOR_TIMING));
  }, [active, activeProgress]);

  const handlePressIn = useCallback(() => {
    pressScale.set(withTiming(0.96, { duration: 90 }));
  }, [pressScale]);

  const handlePressOut = useCallback(() => {
    pressScale.set(withTiming(1, { duration: 140 }));
  }, [pressScale]);

  const labelStyle = useAnimatedStyle(() => ({
    color: interpolateColor(activeProgress.value, [0, 1], [inkMutedColor, inkColor]),
    transform: [{ scale: pressScale.value }],
  }));

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      className={cn(
        'flex-1 items-center justify-center rounded-[10px] px-2 py-2',
        showFallbackPill ? 'bg-surface' : undefined,
      )}
    >
      <Animated.Text
        numberOfLines={1}
        style={labelStyle}
        className="text-sm font-semibold tracking-[-0.1px]"
      >
        {label}
      </Animated.Text>
    </Pressable>
  );
}

interface SegmentDividerProps {
  visible: boolean;
  color: string;
}

function SegmentDivider({ visible, color }: SegmentDividerProps) {
  const opacity = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    opacity.set(withTiming(visible ? 1 : 0, { duration: 140 }));
  }, [visible, opacity]);

  const dividerStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.divider, { backgroundColor: color }, dividerStyle]}
    />
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
}: SegmentedControlProps<T>) {
  const colors = useThemeColors();
  const isDark = useColorScheme() === 'dark';
  const reducedMotion = useReducedMotion();

  const [contentWidth, setContentWidth] = useState(0);
  const hasMeasuredRef = useRef(false);
  const indicatorX = useSharedValue(0);

  const activeIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  const segmentWidth = useMemo(() => {
    if (contentWidth <= 0 || options.length === 0) return 0;
    return contentWidth / options.length;
  }, [contentWidth, options.length]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextWidth = event.nativeEvent.layout.width;
      if (nextWidth <= 0) return;

      const nextSegmentWidth = options.length > 0 ? nextWidth / options.length : 0;

      if (!hasMeasuredRef.current || Math.abs(nextWidth - contentWidth) > 0.5) {
        hasMeasuredRef.current = true;
        indicatorX.set(activeIndex * nextSegmentWidth);
        setContentWidth(nextWidth);
      }
    },
    [activeIndex, contentWidth, indicatorX, options.length],
  );

  useEffect(() => {
    if (!hasMeasuredRef.current || segmentWidth <= 0) return;
    const targetX = activeIndex * segmentWidth;
    indicatorX.set(
      reducedMotion ? withTiming(targetX, REDUCED_TIMING) : withSpring(targetX, INDICATOR_SPRING),
    );
  }, [activeIndex, indicatorX, reducedMotion, segmentWidth]);

  const indicatorAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
  }));

  const indicatorSurfaceStyle = useMemo(
    () => ({
      width: segmentWidth,
      backgroundColor: colors.surface,
      borderColor: isDark ? colors.border : 'transparent',
      borderWidth: isDark ? StyleSheet.hairlineWidth : 0,
      shadowColor: isDark ? '#000000' : colors.ink,
      shadowOpacity: isDark ? 0.32 : 0.08,
    }),
    [colors.border, colors.ink, colors.surface, isDark, segmentWidth],
  );

  const handleSelect = useCallback(
    (nextValue: T) => {
      if (nextValue === value) return;
      if (Platform.OS !== 'web') {
        void Haptics.selectionAsync();
      }
      onChange(nextValue);
    },
    [onChange, value],
  );

  return (
    <View
      className={cn('rounded-[14px] border border-border/70 bg-surface-muted p-1', className)}
      accessibilityRole="tablist"
    >
      <View onLayout={handleLayout} className="relative flex-row items-center">
        {segmentWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.indicator, indicatorSurfaceStyle, indicatorAnimatedStyle]}
          />
        ) : null}

        {options.map((option, index) => {
          const active = index === activeIndex;
          const showDivider = index < options.length - 1;
          const dividerVisible = showDivider && activeIndex !== index && activeIndex !== index + 1;

          return (
            <View key={option.value} className="relative flex-1 flex-row items-center">
              <SegmentedTab
                label={option.label}
                active={active}
                showFallbackPill={segmentWidth === 0 && active}
                inkColor={colors.ink}
                inkMutedColor={colors.inkMuted}
                onPress={() => handleSelect(option.value)}
              />
              {showDivider ? (
                <SegmentDivider visible={dividerVisible} color={colors.border} />
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  indicator: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: 10,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2.5,
    elevation: 2,
  },
  divider: {
    position: 'absolute',
    right: 0,
    width: StyleSheet.hairlineWidth,
    height: 14,
    borderRadius: 1,
  },
});
