import { DEFAULT_MIN_PASSWORD_LENGTH } from '@convex-dev/auth/methods/username-password';
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from '@convex-dev/auth/methods/username-password/react';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { api } from '@/convex/_generated/api';
import { formatSignInError, formatSignUpError } from '@/features/auth/auth-errors';

type AuthMode = 'signIn' | 'signUp';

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
    <View className="flex-1 bg-neutral-50 pt-safe pb-safe dark:bg-neutral-950">
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
      >
        <View className="mx-auto w-full max-w-md">
          <Text className="text-4xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
            shäred
          </Text>
          <Text className="mt-2 text-base text-neutral-500 dark:text-neutral-400">
            Shopping list, chores, and shared expenses for your flat — no paywalls.
          </Text>

          {/* Segmented mode switcher */}
          <View className="mt-8 flex-row rounded-2xl bg-neutral-200/80 p-1 dark:bg-neutral-800/80">
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setMode('signIn');
                setError(null);
              }}
              className={`flex-1 items-center rounded-xl py-2.5 ${
                mode === 'signIn' ? 'bg-white dark:bg-neutral-900' : ''
              }`}
            >
              <Text
                className={`text-sm font-semibold ${
                  mode === 'signIn'
                    ? 'text-neutral-950 dark:text-neutral-50'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                Log in
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setMode('signUp');
                setError(null);
              }}
              className={`flex-1 items-center rounded-xl py-2.5 ${
                mode === 'signUp' ? 'bg-white dark:bg-neutral-900' : ''
              }`}
            >
              <Text
                className={`text-sm font-semibold ${
                  mode === 'signUp'
                    ? 'text-neutral-950 dark:text-neutral-50'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                Create account
              </Text>
            </Pressable>
          </View>

          {/* Auth card */}
          <View className="mt-5 rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <Text className="text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
              Username
            </Text>
            <TextInput
              value={username}
              onChangeText={setUsername}
              placeholder="e.g. fynn"
              placeholderTextColor="#9ca3af"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              returnKeyType="next"
              editable={!pending}
              className="mt-2 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-base text-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-50"
            />

            <View className="mt-4 flex-row items-center justify-between">
              <Text className="text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                Password
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowPassword((prev) => !prev)}
                hitSlop={8}
              >
                <Text className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  {showPassword ? 'Hide' : 'Show'}
                </Text>
              </Pressable>
            </View>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder={
                mode === 'signUp'
                  ? `At least ${DEFAULT_MIN_PASSWORD_LENGTH} characters`
                  : 'Enter your password'
              }
              placeholderTextColor="#9ca3af"
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
              textContentType={mode === 'signUp' ? 'newPassword' : 'password'}
              returnKeyType="done"
              onSubmitEditing={() => void handleSubmit()}
              editable={!pending}
              className="mt-2 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-base text-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-50"
            />

            {error ? (
              <View className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 dark:bg-red-950/50">
                <Text className="text-sm font-medium text-red-700 dark:text-red-300">{error}</Text>
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              disabled={!canSubmit}
              onPress={() => void handleSubmit()}
              className={`mt-5 items-center justify-center rounded-2xl py-3.5 ${
                canSubmit ? 'bg-blue-600 active:bg-blue-700' : 'bg-blue-600/40'
              }`}
            >
              {pending ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text className="text-base font-semibold text-white">
                  {mode === 'signUp' ? 'Create account' : 'Log in'}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
