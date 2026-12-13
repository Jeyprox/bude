import { DEFAULT_MIN_PASSWORD_LENGTH } from '@convex-dev/auth/methods/username-password';
import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { Stack, router } from 'expo-router';
import { Check, ChevronDown, ChevronRight, Lock } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ScreenShell } from '@/components/screen-shell';
import { Avatar, Button, Card, Input, SectionLabel, useToast } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { formatIban, isValidIban } from '@/domain/finances/splits';
import { extractConvexErrorMessage, formatChangePasswordError } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

const AVATAR_SWATCHES = [
  '#4F6234', // Deep Olive
  '#C05A36', // Terracotta
  '#2E5A6B', // Slate Teal
  '#8C5A3C', // Warm Umber
  '#6B4E71', // Muted Plum
  '#B07D2B', // Ochre
  '#3D5A80', // Nordic Blue
  '#A64253', // Dusty Rose
] as const;

export default function ProfileScreen() {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const { showToast } = useToast();
  const me = useQuery(api.users.me);
  const updateProfile = useMutation(api.users.updateProfile);
  const changePassword = useMutation(api.auth.changePassword);

  const [nameOverride, setNameOverride] = useState<string | null>(null);
  const [paypalOverride, setPaypalOverride] = useState<string | null>(null);
  const [ibanOverride, setIbanOverride] = useState<string | null>(null);
  const [colorOverride, setColorOverride] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [signOutOthers, setSignOutOthers] = useState(false);
  const [passwordPending, setPasswordPending] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{
    kind: 'error' | 'success';
    text: string;
  } | null>(null);

  if (me === undefined) {
    return (
      <>
        <Stack.Screen options={{ title: 'Profile', headerLargeTitleEnabled: false }} />
        <View className="flex-1 items-center justify-center bg-canvas">
          <ActivityIndicator size="large" />
        </View>
      </>
    );
  }

  if (me === null) {
    return <Stack.Screen options={{ title: 'Profile', headerLargeTitleEnabled: false }} />;
  }

  const name = nameOverride ?? me.name ?? '';
  const paypal = paypalOverride ?? me.paypalHandle ?? '';
  const iban = ibanOverride ?? (me.iban ? formatIban(me.iban) : '');
  const avatarColor = colorOverride ?? me.avatarColor;

  const isDirty =
    name.trim() !== (me.name ?? '') ||
    paypal.trim().replace(/^@+/, '') !== (me.paypalHandle ?? '') ||
    iban.replace(/[\s-]+/g, '').toUpperCase() !== (me.iban ?? '') ||
    avatarColor !== me.avatarColor;

  async function handleSaveProfile() {
    if (!isDirty || saving) return;

    const compactIban = iban.replace(/[\s-]+/g, '').toUpperCase();
    if (compactIban.length > 0 && !isValidIban(compactIban)) {
      showToast({
        message: t('flat.profile.invalidIban'),
        tone: 'danger',
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    setSaving(true);
    try {
      await updateProfile({
        name,
        avatarColor,
        paypalHandle: paypal,
        iban,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      showToast({
        message: extractConvexErrorMessage(err, t('flat.profile.saveError')),
        tone: 'danger',
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSaving(false);
    }
  }

  async function handleChangePassword() {
    setPasswordPending(true);
    setPasswordStatus(null);
    try {
      const result = await changePassword({
        currentPassword,
        newPassword,
        signOutOtherSessions: signOutOthers,
      });
      if (result.success) {
        setCurrentPassword('');
        setNewPassword('');
        setPasswordStatus({ kind: 'success', text: 'Password updated.' });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        setPasswordStatus({ kind: 'error', text: formatChangePasswordError(result.userError) });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
    } catch (err) {
      setPasswordStatus({
        kind: 'error',
        text: extractConvexErrorMessage(err, 'Could not change password.'),
      });
    } finally {
      setPasswordPending(false);
    }
  }

  return (
    <ScreenShell
      title={t('flat.profile.title')}
      largeTitle={false}
      rightAction={
        Platform.OS !== 'ios' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.save')}
            disabled={!isDirty || saving}
            onPress={() => void handleSaveProfile()}
            hitSlop={8}
            className="px-1 py-1 active:opacity-60"
          >
            <Text
              className={`text-[15px] font-semibold ${
                isDirty ? 'text-accent' : 'text-ink-muted/40'
              }`}
            >
              {saving ? t('common.saving') : t('common.save')}
            </Text>
          </Pressable>
        ) : undefined
      }
    >
      {Platform.OS === 'ios' ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            disabled={!isDirty || saving}
            tintColor={isDirty ? colors.accent : undefined}
            variant={isDirty ? 'done' : 'plain'}
            onPress={() => void handleSaveProfile()}
          >
            {saving ? t('common.saving') : t('common.save')}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}

      <KeyboardAwareScrollView
        className="flex-1 bg-canvas"
        bottomOffset={32}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: 40,
          gap: 24,
        }}
      >
        {/* Live Avatar Hero & Swatch Picker */}
        <View className="items-center">
          <View
            style={{
              width: 80,
              height: 80,
              borderRadius: 40,
              padding: 3,
              borderWidth: 1.5,
              borderColor: colors.border,
            }}
            className="items-center justify-center bg-surface"
          >
            <Avatar
              name={name.trim() || undefined}
              username={me.username}
              color={avatarColor}
              size="xl"
            />
          </View>

          <Text className="mt-3 text-xl font-bold tracking-tight text-ink">
            {name.trim() || `@${me.username}`}
          </Text>
          <Text className="mt-0.5 text-sm text-ink-muted">@{me.username}</Text>

          <View className="mt-4 flex-row flex-wrap justify-center gap-2.5">
            {AVATAR_SWATCHES.map((swatch) => {
              const selected = avatarColor.toLowerCase() === swatch.toLowerCase();
              return (
                <Pressable
                  key={swatch}
                  accessibilityRole="button"
                  accessibilityLabel={`Select avatar color ${swatch}`}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setColorOverride(swatch);
                  }}
                  style={{ backgroundColor: swatch }}
                  className="h-8 w-8 items-center justify-center rounded-full active:opacity-80"
                >
                  {selected ? <Check size={14} color="#ffffff" strokeWidth={2.75} /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Grouped Details Card */}
        <View>
          <SectionLabel className="mb-2 px-1">{t('flat.profile.detailsSection')}</SectionLabel>
          <Card padded={false} className="overflow-hidden">
            <View className="px-4 py-3">
              <Text className="text-xs font-medium text-ink-muted">
                {t('flat.profile.displayName')}
              </Text>
              <TextInput
                value={name}
                onChangeText={setNameOverride}
                placeholder={t('flat.profile.displayNamePlaceholder')}
                placeholderTextColor={colors.inkMuted}
                autoCapitalize="words"
                editable={!saving}
                style={{ paddingHorizontal: 0, paddingVertical: 2 }}
                className="mt-1 text-[16px] text-ink"
              />
            </View>

            <View className="border-t border-border px-4 py-3">
              <Text className="text-xs font-medium text-ink-muted">
                {t('flat.profile.paypalLabel')}
              </Text>
              <View className="mt-1 flex-row items-center">
                <Text className="text-[16px] text-ink-muted">paypal.me/</Text>
                <TextInput
                  value={paypal}
                  onChangeText={setPaypalOverride}
                  placeholder={t('flat.profile.paypalPlaceholder')}
                  placeholderTextColor={colors.inkMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!saving}
                  style={{ paddingHorizontal: 0, paddingVertical: 2 }}
                  className="flex-1 text-[16px] text-ink"
                />
              </View>
            </View>

            <View className="border-t border-border px-4 py-3">
              <Text className="text-xs font-medium text-ink-muted">
                {t('flat.profile.ibanLabel')}
              </Text>
              <TextInput
                value={iban}
                onChangeText={setIbanOverride}
                placeholder="DE89 3704 0044 0532 0130 00"
                placeholderTextColor={colors.inkMuted}
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!saving}
                style={{ paddingHorizontal: 0, paddingVertical: 2 }}
                className="mt-1 font-mono text-[15px] text-ink"
              />
            </View>
          </Card>
          <Text className="mt-1.5 px-1 text-xs text-ink-muted">
            {t('flat.profile.paymentHint')}
          </Text>
        </View>

        {/* Security / Password Card */}
        <View>
          <SectionLabel className="mb-2 px-1">{t('flat.profile.securitySection')}</SectionLabel>
          <Card>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setShowPasswordForm((prev) => !prev);
                setPasswordStatus(null);
              }}
              className="flex-row items-center justify-between"
            >
              <View className="flex-row items-center gap-2.5">
                <View className="h-8 w-8 items-center justify-center rounded-full bg-surface-muted">
                  <Lock size={15} color={colors.inkMuted} strokeWidth={2} />
                </View>
                <Text className="text-[15px] font-medium text-ink">
                  {t('flat.profile.changePassword')}
                </Text>
              </View>
              {showPasswordForm ? (
                <ChevronDown size={18} color={colors.inkMuted} strokeWidth={2} />
              ) : (
                <ChevronRight size={18} color={colors.inkMuted} strokeWidth={2} />
              )}
            </Pressable>

            {showPasswordForm ? (
              <View className="mt-3.5 gap-2.5 border-t border-border pt-3.5">
                <Input
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  placeholder="Current password"
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="current-password"
                  editable={!passwordPending}
                  className="py-2.5"
                />
                <Input
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder={`New password (min ${DEFAULT_MIN_PASSWORD_LENGTH} chars)`}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="new-password"
                  editable={!passwordPending}
                  className="py-2.5"
                />
                <View className="flex-row items-center justify-between py-1">
                  <Text className="text-sm text-ink-muted">Sign out other devices</Text>
                  <Switch
                    value={signOutOthers}
                    disabled={passwordPending}
                    trackColor={{ false: colors.surfaceMuted, true: colors.accent }}
                    thumbColor="#ffffff"
                    onValueChange={setSignOutOthers}
                  />
                </View>
                {passwordStatus ? (
                  <Text
                    className={`text-sm font-medium ${
                      passwordStatus.kind === 'error' ? 'text-danger' : 'text-success'
                    }`}
                  >
                    {passwordStatus.text}
                  </Text>
                ) : null}
                <Button
                  label="Update password"
                  size="sm"
                  loading={passwordPending}
                  disabled={!currentPassword || !newPassword}
                  onPress={() => void handleChangePassword()}
                />
              </View>
            ) : null}
          </Card>
        </View>
      </KeyboardAwareScrollView>
    </ScreenShell>
  );
}
