import { useAuthActions } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  Bell,
  ChevronRight,
  DoorOpen,
  Globe,
  LogOut,
  Plane,
  UserPlus,
  Webhook,
} from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ScreenShell } from '@/components/screen-shell';
import {
  Avatar,
  Badge,
  Card,
  NativeMenuPicker,
  SectionLabel,
  TabScreenSkeleton,
} from '@/components/ui';
import type { NativeMenuPickerOption } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { formatIbanShort } from '@/domain/finances/splits';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import {
  clearActiveDevicePushToken,
  getActiveDevicePushToken,
  requestDevicePushTokenAsync,
} from '@/features/notifications/use-push-notifications';
import { getLanguagePreference, setLanguagePreference, type LanguagePreference } from '@/i18n';
import { clearQueryCache, useCachedQueryData } from '@/lib/query-cache';
import { useThemeColors } from '@/lib/theme';

export default function FlatScreen() {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const liveFlat = useQuery(api.flats.getMyFlat);
  const liveMe = useQuery(api.users.me);
  const myFlat = useCachedQueryData('flats:myFlat', liveFlat);
  const me = useCachedQueryData('users:me', liveMe);
  const notificationSettings = useQuery(api.notifications.getNotificationSettings);
  const { signOut } = useAuthActions();

  const setAwayMode = useMutation(api.flats.setAwayMode);
  const leaveFlat = useMutation(api.flats.leaveFlat);
  const setNotificationsEnabled = useMutation(api.notifications.setNotificationsEnabled);
  const registerPushToken = useMutation(api.notifications.registerPushToken);
  const unregisterPushToken = useMutation(api.notifications.unregisterPushToken);

  const [awayPending, setAwayPending] = useState(false);
  const [notifPending, setNotifPending] = useState(false);
  const [notifNote, setNotifNote] = useState<string | null>(null);
  const [langPref, setLangPref] = useState<LanguagePreference>(() => getLanguagePreference());

  const languageOptions: NativeMenuPickerOption[] = [
    { value: 'system', label: t('flat.languageSystem') },
    { value: 'en-GB', label: t('flat.languageEnGB') },
    { value: 'de-DE', label: t('flat.languageDeDE') },
  ];

  if (myFlat === undefined || me === undefined) {
    return (
      <ScreenShell title={t('flat.title')}>
        <TabScreenSkeleton showHero={false} rows={4} />
      </ScreenShell>
    );
  }

  if (myFlat === null || me === null) {
    return <ScreenShell title={t('flat.title')} />;
  }

  const { flat, myMembership, members } = myFlat;

  async function handleToggleAwayMode(nextValue: boolean) {
    setAwayPending(true);
    try {
      await setAwayMode({ flatId: flat.id, isAway: nextValue });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (err) {
      Alert.alert('Error', extractConvexErrorMessage(err, 'Could not update Away Mode.'));
    } finally {
      setAwayPending(false);
    }
  }

  async function handleToggleNotifications(nextValue: boolean) {
    setNotifPending(true);
    setNotifNote(null);
    try {
      await setNotificationsEnabled({ enabled: nextValue });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

      if (nextValue) {
        const result = await requestDevicePushTokenAsync(true);
        if (result.status === 'granted' && result.token) {
          await registerPushToken({ token: result.token });
        } else if (result.reason) {
          setNotifNote(result.reason);
        }
      }
    } catch (err) {
      Alert.alert('Error', extractConvexErrorMessage(err, 'Could not update notifications.'));
    } finally {
      setNotifPending(false);
    }
  }

  async function handleSignOut() {
    const token = getActiveDevicePushToken();
    if (token) {
      try {
        await unregisterPushToken({ token });
      } catch {
        // Proceed with sign-out even if token cleanup fails offline.
      }
      clearActiveDevicePushToken();
    }
    clearQueryCache();
    await signOut();
  }

  function handleLeaveFlat() {
    const isLastMember = members.length <= 1;
    Alert.alert(
      `Leave "${flat.name}"?`,
      isLastMember
        ? 'You are the only member, so leaving will remove this flat.'
        : 'You can rejoin later with a valid invite code.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave flat',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await leaveFlat({ flatId: flat.id });
              } catch (err) {
                Alert.alert('Error', extractConvexErrorMessage(err, 'Could not leave flat.'));
              }
            })();
          },
        },
      ],
    );
  }

  return (
    <ScreenShell
      title={flat.name}
      subtitle={`${t('common.roommates', { count: members.length })}, ${flat.currency}`}
    >
      <KeyboardAwareScrollView
        className="flex-1 bg-canvas"
        bottomOffset={32}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 20 }}
      >
        {/* Account Entry Row -> Nested Profile Page */}
        <Card padded={false} className="overflow-hidden">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit your profile"
            onPress={() => router.push('/(tabs)/(flat)/profile')}
            className="flex-row items-center justify-between px-4 py-3.5 active:bg-surface-muted/60"
          >
            <View className="min-w-0 flex-1 flex-row items-center gap-3 pr-2">
              <Avatar name={me.name} username={me.username} color={me.avatarColor} size="md" />
              <View className="min-w-0 flex-1">
                <Text className="text-[16px] font-semibold text-ink" numberOfLines={1}>
                  {me.name ?? `@${me.username}`}
                </Text>
                <Text className="mt-0.5 text-xs text-ink-muted" numberOfLines={1}>
                  {me.paypalHandle && me.iban
                    ? `paypal.me/${me.paypalHandle} · ${t('flat.ibanSaved')}`
                    : me.paypalHandle
                      ? `paypal.me/${me.paypalHandle}`
                      : me.iban
                        ? `IBAN · ${formatIbanShort(me.iban)}`
                        : t('flat.accountSubtitleFallback')}
                </Text>
              </View>
            </View>
            <ChevronRight size={18} color={colors.inkMuted} strokeWidth={2} />
          </Pressable>
        </Card>

        <View>
          <SectionLabel className="mb-2 px-1">{t('flat.roommatesSection')}</SectionLabel>
          <Card padded={false} className="overflow-hidden">
            {members.map((member, idx) => {
              const isMe = member.userId === me.id;
              return (
                <View
                  key={member.membershipId}
                  className={`flex-row items-center justify-between px-4 py-3 ${
                    idx > 0 ? 'border-t border-border' : ''
                  }`}
                >
                  <View className="flex-1 flex-row items-center gap-3">
                    <Avatar
                      name={member.name}
                      username={member.username}
                      color={member.avatarColor}
                    />
                    <View className="flex-1">
                      <Text className="text-[15px] font-medium text-ink">
                        {member.name ?? `@${member.username}`}
                        {isMe ? ` (${t('common.you')})` : ''}
                      </Text>
                      <Text className="text-xs text-ink-muted">@{member.username}</Text>
                    </View>
                  </View>

                  <View className="flex-row items-center gap-1.5">
                    {member.isAway ? <Badge label={t('chores.awayBadge')} tone="warning" /> : null}
                  </View>
                </View>
              );
            })}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('flat.inviteRoommate')}
              onPress={() => router.push('/invite-flat')}
              className="flex-row items-center justify-between border-t border-border px-4 py-3.5 active:bg-surface-muted/60"
            >
              <View className="flex-row items-center gap-3">
                <View className="h-10 w-10 items-center justify-center rounded-full bg-accent-soft">
                  <UserPlus size={18} color={colors.accent} strokeWidth={2} />
                </View>
                <Text className="text-[15px] font-medium text-ink">{t('flat.inviteRoommate')}</Text>
              </View>
              <View className="flex-row items-center gap-1.5">
                <Text className="font-mono text-xs font-semibold tracking-[1.5px] text-ink-muted">
                  {flat.inviteCode}
                </Text>
                <ChevronRight size={17} color={colors.inkMuted} strokeWidth={2} />
              </View>
            </Pressable>
          </Card>
        </View>

        <View>
          <SectionLabel className="mb-2 px-1">{t('flat.preferencesSection')}</SectionLabel>
          <Card padded={false} className="overflow-hidden">
            <View className="flex-row items-center justify-between px-4 py-3.5">
              <View className="flex-1 flex-row items-start gap-3 pr-4">
                <View className="mt-0.5">
                  <Plane size={18} color={colors.inkMuted} strokeWidth={2} />
                </View>
                <View className="flex-1">
                  <Text className="text-[15px] font-semibold text-ink">{t('flat.awayMode')}</Text>
                  <Text className="mt-0.5 text-sm text-ink-muted">
                    {myMembership.isAway ? t('flat.awayModeOn') : t('flat.awayModeOff')}
                  </Text>
                </View>
              </View>
              <Switch
                value={myMembership.isAway}
                disabled={awayPending}
                trackColor={{ false: colors.surfaceMuted, true: colors.accent }}
                thumbColor="#ffffff"
                onValueChange={(value) => void handleToggleAwayMode(value)}
              />
            </View>

            <View className="border-t border-border px-4 py-3.5">
              <View className="flex-row items-center justify-between">
                <View className="flex-1 flex-row items-start gap-3 pr-4">
                  <View className="mt-0.5">
                    <Bell size={18} color={colors.inkMuted} strokeWidth={2} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-[15px] font-semibold text-ink">
                      {t('flat.pushNotifications')}
                    </Text>
                    <Text className="mt-0.5 text-sm text-ink-muted">
                      {(notificationSettings?.enabled ?? true)
                        ? notificationSettings && notificationSettings.deviceCount > 0
                          ? t('flat.pushNotificationsDevices', {
                              count: notificationSettings.deviceCount,
                            })
                          : t('flat.pushNotificationsOn')
                        : t('flat.pushNotificationsOff')}
                    </Text>
                  </View>
                </View>
                <Switch
                  value={notificationSettings?.enabled ?? true}
                  disabled={notifPending}
                  trackColor={{ false: colors.surfaceMuted, true: colors.accent }}
                  thumbColor="#ffffff"
                  onValueChange={(value) => void handleToggleNotifications(value)}
                />
              </View>
              {notifNote ? (
                <Text className="mt-2 pl-7.5 text-xs text-ink-muted">{notifNote}</Text>
              ) : null}
            </View>

            <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
              <View className="flex-row items-center gap-3">
                <Globe size={18} color={colors.inkMuted} strokeWidth={2} />
                <Text className="text-[15px] font-semibold text-ink">{t('flat.language')}</Text>
              </View>
              <NativeMenuPicker
                title={t('flat.language')}
                value={langPref}
                options={languageOptions}
                onChange={(next) => {
                  const pref = next as LanguagePreference;
                  setLangPref(pref);
                  void setLanguagePreference(pref);
                }}
              />
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('flat.automationsTitle')}
              onPress={() => router.push('/automations')}
              className="flex-row items-center justify-between border-t border-border px-4 py-3.5 active:bg-surface-muted"
            >
              <View className="flex-1 flex-row items-center gap-3 pr-2">
                <Webhook size={18} color={colors.inkMuted} strokeWidth={2} />
                <View className="flex-1">
                  <Text className="text-[15px] font-semibold text-ink">
                    {t('flat.automationsTitle')}
                  </Text>
                  <Text className="mt-0.5 text-xs text-ink-muted">
                    {flat.webhookToken
                      ? t('flat.automationsActive')
                      : t('flat.automationsSubtitle')}
                  </Text>
                </View>
              </View>
              <ChevronRight size={17} color={colors.inkMuted} strokeWidth={2} />
            </Pressable>
          </Card>
        </View>

        <Card padded={false} className="overflow-hidden">
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleSignOut()}
            className="flex-row items-center gap-3 px-4 py-3.5 active:bg-surface-muted/60"
          >
            <LogOut size={18} color={colors.inkMuted} strokeWidth={2} />
            <Text className="text-[15px] font-medium text-ink">{t('flat.signOut')}</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={handleLeaveFlat}
            className="flex-row items-center gap-3 border-t border-border px-4 py-3.5 active:bg-danger-soft/60"
          >
            <DoorOpen size={18} color={colors.danger} strokeWidth={2} />
            <Text className="text-[15px] font-medium text-danger">{t('flat.leaveFlat')}</Text>
          </Pressable>
        </Card>
      </KeyboardAwareScrollView>
    </ScreenShell>
  );
}
