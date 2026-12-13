import { useAuthActions } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { Coins, Home, User } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Avatar, Button, Card, NativeMenuPicker, SegmentedControl } from '@/components/ui';
import type { NativeMenuPickerOption } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { clearQueryCache } from '@/lib/query-cache';
import { useThemeColors } from '@/lib/theme';

type OnboardingMode = 'create' | 'join';
type Currency = 'EUR' | 'CHF' | 'USD' | 'GBP';

const CURRENCY_MENU_OPTIONS: readonly NativeMenuPickerOption[] = [
  { value: 'EUR', label: 'EUR (€)' },
  { value: 'CHF', label: 'CHF' },
  { value: 'USD', label: 'USD ($)' },
  { value: 'GBP', label: 'GBP (£)' },
];

export default function OnboardingScreen() {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const onboardingOptions = [
    { value: 'create', label: t('onboarding.createFlat') },
    { value: 'join', label: t('onboarding.joinFlat') },
  ] as const;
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

  const previewName = displayName.trim() || me?.name || me?.username || t('common.you');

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

  async function handleSignOut() {
    clearQueryCache();
    await signOut();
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
          {/* Personal Welcome Hero */}
          <View className="items-center">
            <Avatar
              name={previewName}
              username={me?.username ?? 'user'}
              color={me?.avatarColor ?? colors.accent}
              size="xl"
            />
            <Text className="mt-4 text-center text-[28px] font-bold tracking-tight text-ink">
              {t('onboarding.title')}
            </Text>
            <Text className="mt-1 text-center text-[15px] leading-5 text-ink-muted">
              {t('onboarding.subtitle')}
            </Text>
          </View>

          <SegmentedControl
            options={onboardingOptions}
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError(null);
            }}
            className="mt-7"
          />

          {/* Single Grouped Setup Card */}
          <Card padded={false} className="mt-5 overflow-hidden">
            {/* Display Name Row */}
            <View className="h-13 flex-row items-center gap-3 px-4">
              <User size={16} color={colors.inkMuted} strokeWidth={2} />
              <TextInput
                value={displayName}
                onChangeText={setDisplayName}
                placeholder={me?.name ?? t('onboarding.displayNamePlaceholder')}
                placeholderTextColor={colors.inkMuted}
                autoCapitalize="words"
                editable={!pending}
                style={{ paddingHorizontal: 0, paddingVertical: 2 }}
                className="flex-1 text-[16px] text-ink"
              />
            </View>

            {mode === 'create' ? (
              <>
                <View className="h-13 flex-row items-center gap-3 border-t border-border px-4">
                  <Home size={16} color={colors.inkMuted} strokeWidth={2} />
                  <TextInput
                    value={flatName}
                    onChangeText={setFlatName}
                    placeholder={t('onboarding.flatNamePlaceholder')}
                    placeholderTextColor={colors.inkMuted}
                    autoCapitalize="words"
                    returnKeyType="done"
                    onSubmitEditing={() => void handleCreateFlat()}
                    editable={!pending}
                    style={{ paddingHorizontal: 0, paddingVertical: 2 }}
                    className="flex-1 text-[16px] text-ink"
                  />
                </View>

                <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
                  <View className="flex-row items-center gap-3">
                    <Coins size={16} color={colors.inkMuted} strokeWidth={2} />
                    <Text className="text-[15px] font-medium text-ink">
                      {t('onboarding.currency')}
                    </Text>
                  </View>
                  <NativeMenuPicker
                    title={t('onboarding.currency')}
                    value={currency}
                    options={CURRENCY_MENU_OPTIONS}
                    disabled={pending}
                    onChange={(next) => setCurrency(next as Currency)}
                  />
                </View>
              </>
            ) : (
              <View className="border-t border-border px-4 py-5">
                <Text className="text-center text-xs font-medium text-ink-muted">
                  {t('onboarding.inviteCode')}
                </Text>
                <TextInput
                  value={inviteCode}
                  onChangeText={(text) => setInviteCode(text.toUpperCase().replace(/\s+/g, ''))}
                  placeholder="ABC234"
                  placeholderTextColor={colors.inkMuted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={6}
                  returnKeyType="done"
                  onSubmitEditing={() => void handleJoinFlat()}
                  editable={!pending}
                  style={{
                    fontFamily: Platform.select({
                      ios: 'Menlo',
                      android: 'monospace',
                      default: 'monospace',
                    }),
                    fontSize: 32,
                    letterSpacing: 8,
                    paddingLeft: 8,
                  }}
                  className="mt-2 text-center font-bold text-ink"
                />
              </View>
            )}
          </Card>

          {error ? (
            <View className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5">
              <Text className="text-sm font-medium text-danger">{error}</Text>
            </View>
          ) : null}

          <Button
            label={
              mode === 'create' ? t('onboarding.createFlatAction') : t('onboarding.joinFlatAction')
            }
            loading={pending}
            disabled={mode === 'create' ? !canCreate : !canJoin}
            onPress={() => void (mode === 'create' ? handleCreateFlat() : handleJoinFlat())}
            className="mt-5"
          />

          <Button
            label={t('flat.signOut')}
            variant="ghost"
            size="sm"
            onPress={() => void handleSignOut()}
            className="mt-3 self-center"
          />
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
