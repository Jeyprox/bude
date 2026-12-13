import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { cn } from '@/lib/cn';

import { Card } from './card';

export function Skeleton({ className }: { className?: string }) {
  const opacity = useSharedValue(0.45);

  useEffect(() => {
    opacity.set(
      withRepeat(
        withTiming(0.9, {
          duration: 900,
          easing: Easing.inOut(Easing.ease),
        }),
        -1,
        true,
      ),
    );
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View style={animatedStyle} className={cn('rounded-xl bg-surface-muted', className)} />
  );
}

export function TabScreenSkeleton({
  showHero = true,
  rows = 4,
}: {
  showHero?: boolean;
  rows?: number;
}) {
  return (
    <View className="flex-1 gap-5 bg-canvas px-5 pt-4">
      {showHero ? (
        <Card className="gap-3 p-5">
          <Skeleton className="h-3.5 w-24 rounded-md" />
          <Skeleton className="h-9 w-36 rounded-lg" />
          <Skeleton className="h-2 w-full rounded-full" />
        </Card>
      ) : null}

      <Card padded={false} className="overflow-hidden">
        {Array.from({ length: rows }).map((_, idx) => (
          <View
            key={idx}
            className={`flex-row items-center gap-3 px-4 py-3.5 ${
              idx > 0 ? 'border-t border-border' : ''
            }`}
          >
            <Skeleton className="h-8 w-8 rounded-full" />
            <View className="flex-1 gap-2">
              <Skeleton className="h-3.5 w-3/5 rounded-md" />
              <Skeleton className="h-3 w-2/5 rounded-md" />
            </View>
            <Skeleton className="h-5 w-12 rounded-md" />
          </View>
        ))}
      </Card>
    </View>
  );
}
