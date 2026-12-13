import { useAuthActions } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  Bell,
  ChevronRight,
  DoorOpen,
  LogOut,
  Plane,
  UserPlus,
  Webhook,
} from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ScreenShell } from '@/components/screen-shell';
import { Avatar, Badge, Card, SectionLabel, TabScreenSkeleton } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import {
  clearActiveDevicePushToken,
  getActiveDevicePushToken,
  requestDevicePushTokenAsync,
} from '@/features/notifications/use-push-notifications';
import { clearQueryCache, useCachedQueryData } from '@/lib/query-cache';
import { useThemeColors } from '@/lib/theme';

export default function FlatScreen() {
  const colors = useThemeColors();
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

  if (myFlat === undefined || me === undefined) {
    return (
      <ScreenShell title="Flat">
        <TabScreenSkeleton showHero={false} rows={4} />
      </ScreenShell>
    );
  }

  if (myFlat === null || me === null) {
    return <ScreenShell title="Flat" subtitle="No active flat." />;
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
      subtitle={`${members.length} ${members.length === 1 ? 'roommate' : 'roommates'}, ${flat.currency}`}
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
                  {me.paypalHandle
                    ? `paypal.me/${me.paypalHandle}`
                    : 'Profile, PayPal.me & password'}
                </Text>
              </View>
            </View>
            <ChevronRight size={18} color={colors.inkMuted} strokeWidth={2} />
          </Pressable>
        </Card>

        <View>
          <SectionLabel className="mb-2 px-1">Roommates</SectionLabel>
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
                        {isMe ? ' (You)' : ''}
                      </Text>
                      <Text className="text-xs text-ink-muted">@{member.username}</Text>
                    </View>
                  </View>

                  <View className="flex-row items-center gap-1.5">
                    {member.isAway ? <Badge label="Away" tone="warning" /> : null}
                  </View>
                </View>
              );
            })}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Invite roommate"
              onPress={() => router.push('/invite-flat')}
              className="flex-row items-center justify-between border-t border-border px-4 py-3.5 active:bg-surface-muted/60"
            >
              <View className="flex-row items-center gap-3">
                <View className="h-9 w-9 items-center justify-center rounded-full bg-accent-soft">
                  <UserPlus size={17} color={colors.accent} strokeWidth={2} />
                </View>
                <Text className="text-[15px] font-medium text-ink">Invite roommate</Text>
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
          <SectionLabel className="mb-2 px-1">Preferences</SectionLabel>
          <Card padded={false} className="overflow-hidden">
            <View className="flex-row items-center justify-between px-4 py-3.5">
              <View className="flex-1 flex-row items-start gap-3 pr-4">
                <View className="mt-0.5 h-8 w-8 items-center justify-center rounded-full bg-surface-muted">
                  <Plane
                    size={16}
                    color={myMembership.isAway ? colors.warning : colors.inkMuted}
                    strokeWidth={2}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[15px] font-semibold text-ink">Away Mode</Text>
                  <Text className="mt-0.5 text-sm text-ink-muted">
                    {myMembership.isAway
                      ? 'Paused — reminders muted and balance re-baselines on return.'
                      : 'Pause chore reminders and fairness drift while away.'}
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
                  <View className="mt-0.5 h-8 w-8 items-center justify-center rounded-full bg-surface-muted">
                    <Bell
                      size={16}
                      color={
                        (notificationSettings?.enabled ?? true) ? colors.accent : colors.inkMuted
                      }
                      strokeWidth={2}
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="text-[15px] font-semibold text-ink">Push Notifications</Text>
                    <Text className="mt-0.5 text-sm text-ink-muted">
                      {(notificationSettings?.enabled ?? true)
                        ? notificationSettings && notificationSettings.deviceCount > 0
                          ? `Chore reminders & expenses (${notificationSettings.deviceCount} ${notificationSettings.deviceCount === 1 ? 'device' : 'devices'})`
                          : 'Chore reminders & expenses'
                        : 'Muted on all your devices.'}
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
                <Text className="mt-2 pl-11 text-xs text-ink-muted">{notifNote}</Text>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Shortcuts and Home Assistant"
              onPress={() => router.push('/automations')}
              className="flex-row items-center justify-between border-t border-border px-4 py-3.5 active:bg-surface-muted"
            >
              <View className="flex-1 flex-row items-center gap-3 pr-2">
                <View className="h-8 w-8 items-center justify-center rounded-full bg-surface-muted">
                  <Webhook
                    size={16}
                    color={flat.webhookToken ? colors.accent : colors.inkMuted}
                    strokeWidth={2}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[15px] font-semibold text-ink">
                    Shortcuts &amp; Home Assistant
                  </Text>
                  <Text className="mt-0.5 text-xs text-ink-muted">
                    {flat.webhookToken ? 'Webhook active' : 'Add items with Siri or smart buttons'}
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
            <Text className="text-[15px] font-medium text-ink">Sign out</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={handleLeaveFlat}
            className="flex-row items-center gap-3 border-t border-border px-4 py-3.5 active:bg-danger-soft/60"
          >
            <DoorOpen size={18} color={colors.danger} strokeWidth={2} />
            <Text className="text-[15px] font-medium text-danger">Leave flat</Text>
          </Pressable>
        </Card>
      </KeyboardAwareScrollView>
    </ScreenShell>
  );
}
