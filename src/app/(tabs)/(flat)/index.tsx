import { DEFAULT_MIN_PASSWORD_LENGTH } from '@convex-dev/auth/methods/username-password';
import { useAuthActions } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  DoorOpen,
  LogOut,
  Pencil,
  Plane,
  RefreshCw,
  Share2,
} from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, Switch, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ScreenShell } from '@/components/screen-shell';
import { Avatar, Badge, Button, Card, Input, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { extractConvexErrorMessage, formatChangePasswordError } from '@/features/auth/auth-errors';
import {
  clearActiveDevicePushToken,
  getActiveDevicePushToken,
  requestDevicePushTokenAsync,
} from '@/features/notifications/use-push-notifications';
import { useThemeColors } from '@/lib/theme';

const AVATAR_SWATCHES = [
  '#2563EB',
  '#059669',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#DB2777',
  '#0891B2',
  '#4F46E5',
] as const;

export default function FlatScreen() {
  const colors = useThemeColors();
  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const notificationSettings = useQuery(api.notifications.getNotificationSettings);
  const { signOut } = useAuthActions();

  const setAwayMode = useMutation(api.flats.setAwayMode);
  const regenerateInviteCode = useMutation(api.flats.regenerateInviteCode);
  const leaveFlat = useMutation(api.flats.leaveFlat);
  const updateProfile = useMutation(api.users.updateProfile);
  const changePassword = useMutation(api.auth.changePassword);
  const setNotificationsEnabled = useMutation(api.notifications.setNotificationsEnabled);
  const registerPushToken = useMutation(api.notifications.registerPushToken);
  const unregisterPushToken = useMutation(api.notifications.unregisterPushToken);

  const [copied, setCopied] = useState(false);
  const [rotatingCode, setRotatingCode] = useState(false);
  const [awayPending, setAwayPending] = useState(false);
  const [notifPending, setNotifPending] = useState(false);
  const [notifNote, setNotifNote] = useState<string | null>(null);

  const [editingProfile, setEditingProfile] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileColor, setProfileColor] = useState('#2563EB');
  const [profilePending, setProfilePending] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [signOutOthers, setSignOutOthers] = useState(false);
  const [passwordPending, setPasswordPending] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{
    kind: 'error' | 'success';
    text: string;
  } | null>(null);

  if (myFlat === undefined || me === undefined) {
    return (
      <ScreenShell title="Flat">
        <View className="flex-1 items-center justify-center">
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

  function startEditingProfile() {
    setProfileName(me?.name ?? '');
    setProfileColor(me?.avatarColor ?? '#2563EB');
    setProfileError(null);
    setEditingProfile(true);
  }

  async function handleSaveProfile() {
    setProfilePending(true);
    setProfileError(null);
    try {
      await updateProfile({ name: profileName, avatarColor: profileColor });
      setEditingProfile(false);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setProfileError(extractConvexErrorMessage(err, 'Could not update profile.'));
    } finally {
      setProfilePending(false);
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

        <View>
          <View className="mb-2 flex-row items-center justify-between px-1">
            <SectionLabel>Your profile</SectionLabel>
            {!editingProfile ? (
              <Pressable
                accessibilityRole="button"
                onPress={startEditingProfile}
                hitSlop={8}
                className="flex-row items-center gap-1"
              >
                <Pencil size={13} color={colors.accent} strokeWidth={2} />
                <Text className="text-xs font-semibold text-accent">Edit</Text>
              </Pressable>
            ) : null}
          </View>

          <Card>
            {editingProfile ? (
              <View>
                <Input
                  value={profileName}
                  onChangeText={setProfileName}
                  placeholder="Display name"
                  autoCapitalize="words"
                  editable={!profilePending}
                  className="py-2.5"
                />
                <View className="mt-3 flex-row flex-wrap gap-2.5">
                  {AVATAR_SWATCHES.map((swatch) => {
                    const selected = profileColor === swatch;
                    return (
                      <Pressable
                        key={swatch}
                        accessibilityRole="button"
                        onPress={() => setProfileColor(swatch)}
                        style={{ backgroundColor: swatch }}
                        className={`h-8 w-8 rounded-full ${selected ? 'border-2 border-ink' : ''}`}
                      />
                    );
                  })}
                </View>
                {profileError ? (
                  <Text className="mt-2 text-sm text-danger">{profileError}</Text>
                ) : null}
                <View className="mt-4 flex-row gap-2">
                  <Button
                    label="Save"
                    size="sm"
                    loading={profilePending}
                    onPress={() => void handleSaveProfile()}
                    className="flex-1"
                  />
                  <Button
                    label="Cancel"
                    variant="secondary"
                    size="sm"
                    disabled={profilePending}
                    onPress={() => setEditingProfile(false)}
                    className="flex-1"
                  />
                </View>
              </View>
            ) : (
              <View>
                <Text className="text-[15px] font-medium text-ink">
                  {me.name ?? `@${me.username}`}
                </Text>
                <Text className="mt-0.5 text-sm text-ink-muted">Signed in as @{me.username}</Text>
              </View>
            )}

            <View className="mt-4 border-t border-border pt-3.5">
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setShowPasswordForm((prev) => !prev);
                  setPasswordStatus(null);
                }}
                className="flex-row items-center justify-between"
              >
                <Text className="text-sm font-medium text-ink">Change password</Text>
                {showPasswordForm ? (
                  <ChevronDown size={18} color={colors.inkMuted} strokeWidth={2} />
                ) : (
                  <ChevronRight size={18} color={colors.inkMuted} strokeWidth={2} />
                )}
              </Pressable>

              {showPasswordForm ? (
                <View className="mt-3 gap-2.5">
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
