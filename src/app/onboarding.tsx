import { useAuthActions } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Card, Chip, Input, SectionLabel, SegmentedControl } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';

type OnboardingMode = 'create' | 'join';
type Currency = 'EUR' | 'CHF' | 'USD' | 'GBP';

const ONBOARDING_OPTIONS = [
  { value: 'create', label: 'Create a flat' },
  { value: 'join', label: 'Join with code' },
] as const;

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
    <View className="flex-1 bg-canvas pt-safe pb-safe">
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
      >
        <View className="mx-auto w-full max-w-md">
          <Text className="text-3xl font-bold tracking-tight text-ink">
            Welcome{me?.username ? `, @${me.username}` : ''}
          </Text>
          <Text className="mt-1.5 text-base text-ink-muted">
            Set up a new flat or join your roommates with a 6-character invite code.
          </Text>

          <View className="mt-6">
            <SectionLabel className="px-1">Your display name (optional)</SectionLabel>
            <Input
              value={displayName}
              onChangeText={setDisplayName}
              placeholder={me?.name ?? me?.username ?? 'How roommates see you'}
              autoCapitalize="words"
              editable={!pending}
              className="mt-1.5 bg-surface"
            />
          </View>

          <SegmentedControl
            options={ONBOARDING_OPTIONS}
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError(null);
            }}
            className="mt-5"
          />

          <Card className="mt-4">
            {mode === 'create' ? (
              <>
                <SectionLabel>Flat name</SectionLabel>
                <Input
                  value={flatName}
                  onChangeText={setFlatName}
                  placeholder="e.g. Sonnenallee 42"
                  autoCapitalize="words"
                  returnKeyType="done"
                  onSubmitEditing={() => void handleCreateFlat()}
                  editable={!pending}
                  className="mt-2"
                />

                <SectionLabel className="mt-4">Currency</SectionLabel>
                <View className="mt-2 flex-row gap-2">
                  {CURRENCIES.map((item) => (
                    <Chip
                      key={item.code}
                      label={item.label}
                      selected={currency === item.code}
                      onPress={() => setCurrency(item.code)}
                      className="flex-1 items-center rounded-xl py-2.5"
                    />
                  ))}
                </View>

                {error ? (
                  <View className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5">
                    <Text className="text-sm font-medium text-danger">{error}</Text>
                  </View>
                ) : null}

                <Button
                  label="Create flat"
                  loading={pending}
                  disabled={!canCreate}
                  onPress={() => void handleCreateFlat()}
                  className="mt-5"
                />
              </>
            ) : (
              <>
                <SectionLabel>6-character invite code</SectionLabel>
                <Input
                  value={inviteCode}
                  onChangeText={(text) => setInviteCode(text.toUpperCase().replace(/\s+/g, ''))}
                  placeholder="ABC234"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={6}
                  returnKeyType="done"
                  onSubmitEditing={() => void handleJoinFlat()}
                  editable={!pending}
                  className="mt-2 py-3.5 text-center font-mono text-2xl font-bold tracking-[6px]"
                />

                {error ? (
                  <View className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5">
                    <Text className="text-sm font-medium text-danger">{error}</Text>
                  </View>
                ) : null}

                <Button
                  label="Join flat"
                  loading={pending}
                  disabled={!canJoin}
                  onPress={() => void handleJoinFlat()}
                  className="mt-5"
                />
              </>
            )}
          </Card>

          <Button
            label="Sign out"
            variant="ghost"
            size="sm"
            onPress={() => void signOut()}
            className="mt-4"
          />
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
