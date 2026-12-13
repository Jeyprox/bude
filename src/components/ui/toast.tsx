import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { AlertCircle, CheckCircle2 } from 'lucide-react-native';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PropsWithChildren } from 'react';
import { Platform, Pressable, Text, View, useColorScheme } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useThemeColors } from '@/lib/theme';

export type ToastTone = 'neutral' | 'success' | 'danger';

export interface ToastAction {
  label: string;
  onPress: () => void;
}

export interface ToastPayload {
  message: string;
  tone?: ToastTone;
  action?: ToastAction;
  durationMs?: number;
}

interface ActiveToast extends ToastPayload {
  id: number;
}

interface ToastContextValue {
  showToast: (payload: ToastPayload) => void;
  dismissToast: () => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
  dismissToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: PropsWithChildren) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const isDark = useColorScheme() === 'dark';
  const useGlass = Platform.OS === 'ios' && isLiquidGlassAvailable();
  const bottomOffset = insets.bottom + (Platform.OS === 'ios' ? 60 : 88);

  const [toast, setToast] = useState<ActiveToast | null>(null);
  const nextIdRef = useRef(1);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback((payload: ToastPayload) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const id = nextIdRef.current++;
    setToast({ ...payload, id });
    const duration = payload.durationMs ?? (payload.action ? 5000 : 3200);
    timerRef.current = setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
      timerRef.current = null;
    }, duration);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const value = useMemo(() => ({ showToast, dismissToast }), [dismissToast, showToast]);

  const toastInner = toast ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Dismiss notification"
      onPress={dismissToast}
      className="flex-row items-center gap-3 px-4 py-3"
    >
      {toast.tone === 'success' ? (
        <CheckCircle2 size={17} color={colors.accent} strokeWidth={2.2} />
      ) : toast.tone === 'danger' ? (
        <AlertCircle size={17} color={colors.danger} strokeWidth={2.2} />
      ) : null}

      <Text className="shrink text-[13px] font-medium text-ink" numberOfLines={2}>
        {toast.message}
      </Text>

      {toast.action ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            const fn = toast.action?.onPress;
            dismissToast();
            fn?.();
          }}
          className="ml-1 rounded-full bg-accent-soft px-3 py-1 active:opacity-75"
        >
          <Text className="text-xs font-semibold text-accent">{toast.action.label}</Text>
        </Pressable>
      ) : null}
    </Pressable>
  ) : null;

  return (
    <ToastContext.Provider value={value}>
      {children}

      {toast ? (
        <View
          pointerEvents="box-none"
          style={{ bottom: bottomOffset }}
          className="absolute right-4 left-4 items-center"
        >
          <Animated.View
            key={toast.id}
            entering={FadeInDown.springify().damping(22).stiffness(320).mass(0.9)}
            exiting={FadeOutDown.duration(160)}
            className="max-w-full"
          >
            {useGlass ? (
              <GlassView
                glassEffectStyle="regular"
                isInteractive
                tintColor={isDark ? 'rgba(26, 28, 24, 0.72)' : 'rgba(255, 255, 255, 0.82)'}
                style={{ borderRadius: 24, overflow: 'hidden' }}
              >
                {toastInner}
              </GlassView>
            ) : (
              <View
                style={{
                  shadowColor: '#000000',
                  shadowOpacity: isDark ? 0.35 : 0.1,
                  shadowRadius: 12,
                  shadowOffset: { width: 0, height: 4 },
                  elevation: 5,
                }}
                className="overflow-hidden rounded-3xl border border-border bg-surface"
              >
                {toastInner}
              </View>
            )}
          </Animated.View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}
