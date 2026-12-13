import { DEFAULT_MIN_PASSWORD_LENGTH } from '@convex-dev/auth/methods/username-password';
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from '@convex-dev/auth/methods/username-password/react';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Input, SectionLabel, SegmentedControl } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { formatSignInError, formatSignUpError } from '@/features/auth/auth-errors';

type AuthMode = 'signIn' | 'signUp';

const AUTH_OPTIONS = [
  { value: 'signIn', label: 'Log in' },
  { value: 'signUp', label: 'Create account' },
] as const;

export default function AuthScreen() {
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
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
      >
        <View className="mx-auto w-full max-w-md">
          <Text className="text-[36px] font-bold tracking-tight text-ink">shäred</Text>
          <Text className="mt-1.5 text-[15px] leading-5 text-ink-muted">
            Groceries, chores, and shared expenses for your flat.
          </Text>

          <SegmentedControl
            options={AUTH_OPTIONS}
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError(null);
            }}
            className="mt-8"
          />

          <View className="mt-6">
            <SectionLabel className="px-1">Username</SectionLabel>
            <Input
              value={username}
              onChangeText={setUsername}
              placeholder="e.g. fynn"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              returnKeyType="next"
              editable={!pending}
              className="mt-1.5 bg-surface"
            />

            <View className="mt-4 flex-row items-center justify-between px-1">
              <SectionLabel>Password</SectionLabel>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowPassword((prev) => !prev)}
                hitSlop={8}
              >
                <Text className="text-xs font-medium text-accent">
                  {showPassword ? 'Hide' : 'Show'}
                </Text>
              </Pressable>
            </View>
            <Input
              value={password}
              onChangeText={setPassword}
              placeholder={
                mode === 'signUp'
                  ? `At least ${DEFAULT_MIN_PASSWORD_LENGTH} characters`
                  : 'Enter your password'
              }
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
              textContentType={mode === 'signUp' ? 'newPassword' : 'password'}
              returnKeyType="done"
              onSubmitEditing={() => void handleSubmit()}
              editable={!pending}
              className="mt-1.5 bg-surface"
            />

            {error ? (
              <View className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5">
                <Text className="text-sm font-medium text-danger">{error}</Text>
              </View>
            ) : null}

            <Button
              label={mode === 'signUp' ? 'Create account' : 'Log in'}
              loading={pending}
              disabled={!canSubmit}
              onPress={() => void handleSubmit()}
              className="mt-6"
            />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
