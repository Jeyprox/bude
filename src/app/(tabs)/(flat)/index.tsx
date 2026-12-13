import { useAuthActions } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  Bell,
  Check,
  ChevronRight,
  Copy,
  DoorOpen,
  LogOut,
  Plane,
  RefreshCw,
  Share2,
} from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, Switch, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ScreenShell } from '@/components/screen-shell';
import { Avatar, Badge, Button, Card, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import {
  clearActiveDevicePushToken,
  getActiveDevicePushToken,
  requestDevicePushTokenAsync,
} from '@/features/notifications/use-push-notifications';
import { useThemeColors } from '@/lib/theme';

export default function FlatScreen() {
  const colors = useThemeColors();
  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const notificationSettings = useQuery(api.notifications.getNotificationSettings);
  const { signOut } = useAuthActions();

  const setAwayMode = useMutation(api.flats.setAwayMode);
  const regenerateInviteCode = useMutation(api.flats.regenerateInviteCode);
  const leaveFlat = useMutation(api.flats.leaveFlat);
  const setNotificationsEnabled = useMutation(api.notifications.setNotificationsEnabled);
  const registerPushToken = useMutation(api.notifications.registerPushToken);
  const unregisterPushToken = useMutation(api.notifications.unregisterPushToken);

  const [copied, setCopied] = useState(false);
  const [rotatingCode, setRotatingCode] = useState(false);
  const [awayPending, setAwayPending] = useState(false);
  const [notifPending, setNotifPending] = useState(false);
  const [notifNote, setNotifNote] = useState<string | null>(null);

  if (myFlat === undefined || me === undefined) {
    return (
      <ScreenShell title="Flat">
        <View className="flex-1 items-center justify-center bg-canvas">
          <ActivityIndicator size="large" />
        </View>
      </ScreenShell>
    );
  }

  if (myFlat === null || me === null) {
    return <ScreenShell title="Flat" subtitle="No active flat." />;
  }

  const { flat, myMembership, members } = myFlat;
  const isAdmin = myMembership.role === 'admin';

  async function handleCopyInviteCode() {
    await Clipboard.setStringAsync(flat.inviteCode);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleShareInviteCode() {
    await Share.share({
      message: `Join our flat "${flat.name}" on shäred with invite code: ${flat.inviteCode}`,
    });
  }

  function handleRotateInviteCode() {
    Alert.alert(
      'Generate new invite code?',
      'The current code will stop working immediately for new roommates.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Generate',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setRotatingCode(true);
              try {
                await regenerateInviteCode({ flatId: flat.id });
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              } catch (err) {
                Alert.alert('Error', extractConvexErrorMessage(err, 'Could not rotate code.'));
              } finally {
                setRotatingCode(false);
              }
            })();
          },
        },
      ],
    );
  }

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
          <Card padded={false} className="px-4 py-1">
            {members.map((member, idx) => {
              const isMe = member.userId === me.id;
              return (
                <View
                  key={member.membershipId}
                  className={`flex-row items-center justify-between py-3 ${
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
                    {member.role === 'admin' ? <Badge label="Admin" tone="accent" /> : null}
                  </View>
                </View>
              );
            })}

            <View className="border-t border-border py-3.5">
              <View className="flex-row items-center justify-between">
                <View>
                  <Text className="text-xs text-ink-muted">Invite code</Text>
                  <Text className="mt-0.5 font-mono text-lg font-bold tracking-[4px] text-ink">
                    {flat.inviteCode}
                  </Text>
                </View>
                <View className="flex-row items-center gap-2">
                  <Button
                    accessibilityLabel={copied ? 'Copied invite code' : 'Copy invite code'}
                    icon={
                      copied ? (
                        <Check size={16} color="#ffffff" strokeWidth={2.25} />
                      ) : (
                        <Copy size={16} color="#ffffff" strokeWidth={2} />
                      )
                    }
                    label={copied ? 'Copied' : 'Copy'}
                    size="sm"
                    onPress={() => void handleCopyInviteCode()}
                  />
                  <Button
                    accessibilityLabel="Share invite code"
                    icon={<Share2 size={16} color={colors.ink} strokeWidth={2} />}
                    variant="secondary"
                    size="sm"
                    onPress={() => void handleShareInviteCode()}
                    className="h-9 w-9 px-0 py-0"
                  />
                  {isAdmin ? (
                    <Button
                      accessibilityLabel="Generate new invite code"
                      icon={<RefreshCw size={16} color={colors.ink} strokeWidth={2} />}
                      variant="secondary"
                      size="sm"
                      loading={rotatingCode}
                      onPress={handleRotateInviteCode}
                      className="h-9 w-9 px-0 py-0"
                    />
                  ) : null}
                </View>
              </View>
            </View>
          </Card>
        </View>

        <View>
          <SectionLabel className="mb-2 px-1">Preferences</SectionLabel>
          <Card padded={false} className="px-4 py-1">
            <View className="flex-row items-center justify-between py-3.5">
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
                onValueChange={(value) => void handleToggleAwayMode(value)}
              />
            </View>

            <View className="border-t border-border py-3.5">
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
                  onValueChange={(value) => void handleToggleNotifications(value)}
                />
              </View>
              {notifNote ? (
                <Text className="mt-2 pl-11 text-xs text-ink-muted">{notifNote}</Text>
              ) : null}
            </View>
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
