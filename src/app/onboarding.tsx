import { useAuthActions } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { api } from '@/convex/_generated/api';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';

type OnboardingMode = 'create' | 'join';
type Currency = 'EUR' | 'CHF' | 'USD' | 'GBP';

const CURRENCIES: readonly { code: Currency; label: string }[] = [
  { code: 'EUR', label: 'EUR €' },
  { code: 'CHF', label: 'CHF' },
  { code: 'USD', label: 'USD $' },
  { code: 'GBP', label: 'GBP £' },
];

export default function OnboardingScreen() {
  const me = useQuery(api.users.me);
  const { signOut } = useAuthActions();
  const createFlat = useMutation(api.flats.createFlat);
  const joinFlat = useMutation(api.flats.joinFlatByInviteCode);
  const updateProfile = useMutation(api.users.updateProfile);

  const [mode, setMode] = useState<OnboardingMode>('create');
  const [displayName, setDisplayName] = useState('');
  const [flatName, setFlatName] = useState('');
  const [currency, setCurrency] = useState<Currency>('EUR');
  const [inviteCode, setInviteCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canCreate = !pending && flatName.trim().length > 0;
  const canJoin = !pending && inviteCode.trim().length === 6;

  async function saveDisplayNameIfProvided() {
    const trimmed = displayName.trim();
    if (trimmed.length > 0 && trimmed !== me?.name) {
      await updateProfile({ name: trimmed });
    }
  }

  async function handleCreateFlat() {
    if (!canCreate) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await saveDisplayNameIfProvided();
      await createFlat({ name: flatName.trim(), currency });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not create flat.'));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPending(false);
    }
  }

  async function handleJoinFlat() {
    if (!canJoin) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await saveDisplayNameIfProvided();
      await joinFlat({ inviteCode: inviteCode.trim().toUpperCase() });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not join flat.'));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPending(false);
    }
  }

  return (
    <View className="flex-1 bg-neutral-50 pt-safe pb-safe dark:bg-neutral-950">
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
      >
        <View className="mx-auto w-full max-w-md">
          <Text className="text-3xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50">
            Welcome{me?.username ? `, @${me.username}` : ''}
          </Text>
          <Text className="mt-1.5 text-base text-neutral-500 dark:text-neutral-400">
            Set up a new flat or join your roommates with a 6-character invite code.
          </Text>

          {/* Optional display name */}
          <View className="mt-6 rounded-3xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <Text className="text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
              Your display name (optional)
            </Text>
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              placeholder={me?.name ?? me?.username ?? 'How roommates see you'}
              placeholderTextColor="#9ca3af"
              autoCapitalize="words"
              editable={!pending}
              className="mt-2 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-base text-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-50"
            />
          </View>

          {/* Mode toggle */}
          <View className="mt-5 flex-row rounded-2xl bg-neutral-200/80 p-1 dark:bg-neutral-800/80">
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setMode('create');
                setError(null);
              }}
              className={`flex-1 items-center rounded-xl py-2.5 ${
                mode === 'create' ? 'bg-white dark:bg-neutral-900' : ''
              }`}
            >
              <Text
                className={`text-sm font-semibold ${
                  mode === 'create'
                    ? 'text-neutral-950 dark:text-neutral-50'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                Create a flat
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setMode('join');
                setError(null);
              }}
              className={`flex-1 items-center rounded-xl py-2.5 ${
                mode === 'join' ? 'bg-white dark:bg-neutral-900' : ''
              }`}
            >
              <Text
                className={`text-sm font-semibold ${
                  mode === 'join'
                    ? 'text-neutral-950 dark:text-neutral-50'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                Join with code
              </Text>
            </Pressable>
          </View>

          {/* Form card */}
          <View className="mt-4 rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            {mode === 'create' ? (
              <>
                <Text className="text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                  Flat name
                </Text>
                <TextInput
                  value={flatName}
                  onChangeText={setFlatName}
                  placeholder="e.g. Sonnenallee 42"
                  placeholderTextColor="#9ca3af"
                  autoCapitalize="words"
                  returnKeyType="done"
                  onSubmitEditing={() => void handleCreateFlat()}
                  editable={!pending}
                  className="mt-2 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-base text-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-50"
                />

                <Text className="mt-4 text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                  Currency
                </Text>
                <View className="mt-2 flex-row gap-2">
                  {CURRENCIES.map((item) => {
                    const selected = currency === item.code;
                    return (
                      <Pressable
                        key={item.code}
                        accessibilityRole="button"
                        onPress={() => setCurrency(item.code)}
                        className={`flex-1 items-center rounded-xl border py-2.5 ${
                          selected
                            ? 'border-blue-600 bg-blue-50 dark:border-blue-500 dark:bg-blue-950/60'
                            : 'border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800'
                        }`}
                      >
                        <Text
                          className={`text-sm font-semibold ${
                            selected
                              ? 'text-blue-700 dark:text-blue-300'
                              : 'text-neutral-600 dark:text-neutral-300'
                          }`}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {error ? (
                  <View className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 dark:bg-red-950/50">
                    <Text className="text-sm font-medium text-red-700 dark:text-red-300">
                      {error}
                    </Text>
                  </View>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  disabled={!canCreate}
                  onPress={() => void handleCreateFlat()}
                  className={`mt-5 items-center justify-center rounded-2xl py-3.5 ${
                    canCreate ? 'bg-blue-600 active:bg-blue-700' : 'bg-blue-600/40'
                  }`}
                >
                  {pending ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text className="text-base font-semibold text-white">Create flat</Text>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                <Text className="text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                  6-character invite code
                </Text>
                <TextInput
                  value={inviteCode}
                  onChangeText={(text) => setInviteCode(text.toUpperCase().replace(/\s+/g, ''))}
                  placeholder="ABC234"
                  placeholderTextColor="#9ca3af"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={6}
                  returnKeyType="done"
                  onSubmitEditing={() => void handleJoinFlat()}
                  editable={!pending}
                  className="mt-2 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3.5 text-center font-mono text-2xl font-bold tracking-[6px] text-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-50"
                />

                {error ? (
                  <View className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 dark:bg-red-950/50">
                    <Text className="text-sm font-medium text-red-700 dark:text-red-300">
                      {error}
                    </Text>
                  </View>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  disabled={!canJoin}
                  onPress={() => void handleJoinFlat()}
                  className={`mt-5 items-center justify-center rounded-2xl py-3.5 ${
                    canJoin ? 'bg-blue-600 active:bg-blue-700' : 'bg-blue-600/40'
                  }`}
                >
                  {pending ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text className="text-base font-semibold text-white">Join flat</Text>
                  )}
                </Pressable>
              </>
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => void signOut()}
            className="mt-6 items-center py-2"
          >
            <Text className="text-sm font-medium text-neutral-500 dark:text-neutral-400">
              Sign out
            </Text>
          </Pressable>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
