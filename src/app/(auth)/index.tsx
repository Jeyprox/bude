import { DEFAULT_MIN_PASSWORD_LENGTH } from '@convex-dev/auth/methods/username-password';
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from '@convex-dev/auth/methods/username-password/react';
import * as Haptics from 'expo-haptics';
import { Eye, EyeOff, Home, Lock, User } from 'lucide-react-native';
import { useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Card, SegmentedControl } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { formatSignInError, formatSignUpError } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

type AuthMode = 'signIn' | 'signUp';

export default function AuthScreen() {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const authOptions = [
    { value: 'signIn', label: t('auth.signIn') },
    { value: 'signUp', label: t('auth.createAccount') },
  ] as const;
  const passwordInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { signIn, pending: signInPending } = useSignInWithUsernamePassword(api.auth);
  const { signUp, pending: signUpPending } = useSignUpWithUsernamePassword(api.auth);

  const [mode, setMode] = useState<AuthMode>('signIn');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pending = signInPending || signUpPending;
  const trimmedUsername = username.trim();
  const canSubmit = !pending && trimmedUsername.length > 0 && password.length > 0;

  async function handleSubmit() {
    if (!canSubmit) {
      return;
    }

    setError(null);

    if (mode === 'signUp') {
      const result = await signUp({ username: trimmedUsername, password });
      if (result.status === 'complete') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return;
      }
      setError(formatSignUpError(result.userError));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    const result = await signIn({ username: trimmedUsername, password });
    if (result.status === 'complete') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return;
    }
    setError(formatSignInError(result.userError));
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  }

  return (
    <View className="flex-1 bg-canvas pt-safe pb-safe">
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
      >
        <View className="mx-auto w-full max-w-md">
          {/* Warm Brand Mark */}
          <View className="items-center">
            <View className="h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft">
              <Home size={26} color={colors.accent} strokeWidth={2} />
            </View>
            <Text className="mt-4 text-[34px] font-bold tracking-tight text-ink">bude</Text>
            <Text className="mt-1 text-center text-[15px] leading-5 text-ink-muted">
              {t('auth.tagline')}
            </Text>
          </View>

          <SegmentedControl
            options={authOptions}
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError(null);
            }}
            className="mt-8"
          />

          {/* Grouped Credentials Card */}
          <Card padded={false} className="mt-5 overflow-hidden">
            <View className="h-13 flex-row items-center gap-3 px-4">
              <User size={17} color={colors.inkMuted} strokeWidth={2} />
              <TextInput
                value={username}
                onChangeText={setUsername}
                placeholder={t('auth.username')}
                placeholderTextColor={colors.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                returnKeyType="next"
                onSubmitEditing={() => passwordInputRef.current?.focus()}
                editable={!pending}
                style={{ paddingHorizontal: 0, paddingVertical: 2 }}
                className="flex-1 text-[16px] text-ink"
              />
            </View>

            <View className="h-13 flex-row items-center gap-3 border-t border-border px-4">
              <Lock size={17} color={colors.inkMuted} strokeWidth={2} />
              <TextInput
                ref={passwordInputRef}
                value={password}
                onChangeText={setPassword}
                placeholder={
                  mode === 'signUp'
                    ? t('auth.passwordPlaceholder', { min: DEFAULT_MIN_PASSWORD_LENGTH })
                    : t('auth.password')
                }
                placeholderTextColor={colors.inkMuted}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
                textContentType={mode === 'signUp' ? 'newPassword' : 'password'}
                returnKeyType="done"
                onSubmitEditing={() => void handleSubmit()}
                editable={!pending}
                style={{ paddingHorizontal: 0, paddingVertical: 2 }}
                className="flex-1 text-[16px] text-ink"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                onPress={() => setShowPassword((prev) => !prev)}
                hitSlop={10}
                className="p-1 active:opacity-60"
              >
                {showPassword ? (
                  <EyeOff size={17} color={colors.inkMuted} strokeWidth={2} />
                ) : (
                  <Eye size={17} color={colors.inkMuted} strokeWidth={2} />
                )}
              </Pressable>
            </View>
          </Card>

          {error ? (
            <View className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5">
              <Text className="text-sm font-medium text-danger">{error}</Text>
            </View>
          ) : null}

          <Button
            label={mode === 'signUp' ? t('auth.createAccount') : t('auth.signIn')}
            loading={pending}
            disabled={!canSubmit}
            onPress={() => void handleSubmit()}
            className="mt-5"
          />
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
