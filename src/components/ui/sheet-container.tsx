import type { PropsWithChildren } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useThemeColors } from '@/lib/theme';

const FULLSCREEN_THRESHOLD_RATIO = 0.9;

export function SheetContainer({ children }: PropsWithChildren) {
  const colors = useThemeColors();
  const { height: windowHeight } = useWindowDimensions();
  const { progress: keyboardProgress } = useReanimatedKeyboardAnimation();
  const isFullScreen = useSharedValue(0);

  const solidBgStyle = useAnimatedStyle(() => {
    const targetOpacity = Math.max(isFullScreen.value, keyboardProgress.value);
    return {
      opacity: targetOpacity,
    };
  });

  if (Platform.OS !== 'ios') {
    return <View className="flex-1 bg-canvas pb-safe">{children}</View>;
  }

  return (
    <View
      onLayout={(event) => {
        const nextFull =
          windowHeight > 0 &&
          event.nativeEvent.layout.height >= windowHeight * FULLSCREEN_THRESHOLD_RATIO;
        isFullScreen.set(
          withTiming(nextFull ? 1 : 0, {
            duration: 200,
            easing: Easing.out(Easing.cubic),
          }),
        );
      }}
      className="flex-1 pb-safe"
    >
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }, solidBgStyle]}
      />
      {children}
    </View>
  );
}
