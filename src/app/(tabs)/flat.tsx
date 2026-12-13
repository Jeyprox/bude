import { DEFAULT_MIN_PASSWORD_LENGTH } from '@convex-dev/auth/methods/username-password';
import { useAuthActions } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  Share,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ScreenShell } from '@/components/screen-shell';
import { api } from '@/convex/_generated/api';
import { extractConvexErrorMessage, formatChangePasswordError } from '@/features/auth/auth-errors';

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

function getInitials(name: string | undefined, username: string): string {
  const source = name?.trim() || username;
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export default function FlatScreen() {
  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const { signOut } = useAuthActions();

  const setAwayMode = useMutation(api.flats.setAwayMode);
  const regenerateInviteCode = useMutation(api.flats.regenerateInviteCode);
  const leaveFlat = useMutation(api.flats.leaveFlat);
  const updateProfile = useMutation(api.users.updateProfile);
  const changePassword = useMutation(api.auth.changePassword);

  const [copied, setCopied] = useState(false);
  const [rotatingCode, setRotatingCode] = useState(false);
  const [awayPending, setAwayPending] = useState(false);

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
      subtitle={`${members.length} ${members.length === 1 ? 'roommate' : 'roommates'} · ${flat.currency}`}
    >
      <KeyboardAwareScrollView
        bottomOffset={32}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24, gap: 16 }}
      >
        {/* Invite code card */}
        <View className="rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <Text className="text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
            Flat invite code
          </Text>
          <Text className="mt-2 font-mono text-3xl font-bold tracking-[6px] text-neutral-950 dark:text-neutral-50">
            {flat.inviteCode}
          </Text>
          <Text className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Share this 6-character code with roommates so they can join your flat.
          </Text>

          <View className="mt-4 flex-row gap-2.5">
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleCopyInviteCode()}
              className="flex-1 items-center rounded-xl bg-blue-600 py-2.5 active:bg-blue-700"
            >
              <Text className="text-sm font-semibold text-white">
                {copied ? 'Copied!' : 'Copy code'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleShareInviteCode()}
              className="flex-1 items-center rounded-xl border border-neutral-200 bg-neutral-50 py-2.5 active:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800"
            >
              <Text className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                Share
              </Text>
            </Pressable>
            {isAdmin ? (
              <Pressable
                accessibilityRole="button"
                disabled={rotatingCode}
                onPress={handleRotateInviteCode}
                className="items-center justify-center rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 active:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800"
              >
                <Text className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                  {rotatingCode ? '…' : 'New'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Away Mode card */}
        <View className="flex-row items-center justify-between rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <View className="flex-1 pr-4">
            <Text className="text-base font-semibold text-neutral-950 dark:text-neutral-50">
              Away Mode
            </Text>
            <Text className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              {myMembership.isAway
                ? 'Paused: chore reminders are muted and your fairness balance will re-baseline when you return.'
                : 'Pause chore expectations and reminders while you are away or on vacation.'}
            </Text>
          </View>
          <Switch
            value={myMembership.isAway}
            disabled={awayPending}
            onValueChange={(value) => void handleToggleAwayMode(value)}
          />
        </View>

        {/* Roommates card */}
        <View className="rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <Text className="text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
            Roommates
          </Text>
          <View className="mt-3 gap-3">
            {members.map((member) => {
              const isMe = member.userId === me.id;
              return (
                <View key={member.membershipId} className="flex-row items-center justify-between">
                  <View className="flex-1 flex-row items-center gap-3">
                    <View
                      style={{ backgroundColor: member.avatarColor }}
                      className="h-10 w-10 items-center justify-center rounded-full"
                    >
                      <Text className="text-sm font-bold text-white">
                        {getInitials(member.name, member.username)}
                      </Text>
                    </View>
                    <View className="flex-1">
                      <Text className="text-base font-medium text-neutral-950 dark:text-neutral-50">
                        {member.name ?? `@${member.username}`}
                        {isMe ? ' (You)' : ''}
                      </Text>
                      <Text className="text-xs text-neutral-500 dark:text-neutral-400">
                        @{member.username}
                      </Text>
                    </View>
                  </View>

                  <View className="flex-row items-center gap-1.5">
                    {member.isAway ? (
                      <View className="rounded-full bg-amber-100 px-2.5 py-1 dark:bg-amber-950">
                        <Text className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                          Away
                        </Text>
                      </View>
                    ) : null}
                    {member.role === 'admin' ? (
                      <View className="rounded-full bg-blue-100 px-2.5 py-1 dark:bg-blue-950">
                        <Text className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                          Admin
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {/* Profile & Account card */}
        <View className="rounded-3xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
              Your profile
            </Text>
            {!editingProfile ? (
              <Pressable accessibilityRole="button" onPress={startEditingProfile}>
                <Text className="text-sm font-semibold text-blue-600 dark:text-blue-400">Edit</Text>
              </Pressable>
            ) : null}
          </View>

          {editingProfile ? (
            <View className="mt-3">
              <TextInput
                value={profileName}
                onChangeText={setProfileName}
                placeholder="Display name"
                placeholderTextColor="#9ca3af"
                autoCapitalize="words"
                editable={!profilePending}
                className="rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-base text-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-50"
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
                      className={`h-8 w-8 rounded-full ${
                        selected ? 'border-2 border-neutral-950 dark:border-white' : ''
                      }`}
                    />
                  );
                })}
              </View>
              {profileError ? (
                <Text className="mt-2 text-sm text-red-600 dark:text-red-400">{profileError}</Text>
              ) : null}
              <View className="mt-4 flex-row gap-2">
                <Pressable
                  accessibilityRole="button"
                  disabled={profilePending}
                  onPress={() => void handleSaveProfile()}
                  className="flex-1 items-center rounded-xl bg-blue-600 py-2.5"
                >
                  <Text className="text-sm font-semibold text-white">
                    {profilePending ? 'Saving…' : 'Save'}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={profilePending}
                  onPress={() => setEditingProfile(false)}
                  className="flex-1 items-center rounded-xl border border-neutral-200 py-2.5 dark:border-neutral-700"
                >
                  <Text className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                    Cancel
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View className="mt-2">
              <Text className="text-base font-medium text-neutral-950 dark:text-neutral-50">
                {me.name ?? `@${me.username}`}
              </Text>
              <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                Signed in as @{me.username}
              </Text>
            </View>
          )}

          {/* Change password toggle */}
          <View className="mt-5 border-t border-neutral-100 pt-4 dark:border-neutral-800">
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setShowPasswordForm((prev) => !prev);
                setPasswordStatus(null);
              }}
              className="flex-row items-center justify-between"
            >
              <Text className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                Change password
              </Text>
              <Text className="text-sm text-neutral-400">{showPasswordForm ? 'Hide' : 'Open'}</Text>
            </Pressable>

            {showPasswordForm ? (
              <View className="mt-3 gap-2.5">
                <TextInput
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  placeholder="Current password"
                  placeholderTextColor="#9ca3af"
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="current-password"
                  editable={!passwordPending}
                  className="rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-base text-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-50"
                />
                <TextInput
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder={`New password (min ${DEFAULT_MIN_PASSWORD_LENGTH} chars)`}
                  placeholderTextColor="#9ca3af"
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="new-password"
                  editable={!passwordPending}
                  className="rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-base text-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-50"
                />
                <View className="flex-row items-center justify-between py-1">
                  <Text className="text-sm text-neutral-600 dark:text-neutral-400">
                    Sign out other devices
                  </Text>
                  <Switch
                    value={signOutOthers}
                    disabled={passwordPending}
                    onValueChange={setSignOutOthers}
                  />
                </View>
                {passwordStatus ? (
                  <Text
                    className={`text-sm font-medium ${
                      passwordStatus.kind === 'error'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {passwordStatus.text}
                  </Text>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  disabled={passwordPending || !currentPassword || !newPassword}
                  onPress={() => void handleChangePassword()}
                  className={`items-center rounded-xl py-2.5 ${
                    !passwordPending && currentPassword && newPassword
                      ? 'bg-neutral-900 dark:bg-neutral-100'
                      : 'bg-neutral-300 dark:bg-neutral-700'
                  }`}
                >
                  <Text className="text-sm font-semibold text-white dark:text-neutral-950">
                    {passwordPending ? 'Updating…' : 'Update password'}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>

        {/* Danger / Sign out actions */}
        <View className="flex-row gap-3">
          <Pressable
            accessibilityRole="button"
            onPress={handleLeaveFlat}
            className="flex-1 items-center rounded-2xl border border-red-200 bg-red-50 py-3.5 active:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40"
          >
            <Text className="text-sm font-semibold text-red-700 dark:text-red-300">Leave flat</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => void signOut()}
            className="flex-1 items-center rounded-2xl border border-neutral-200 bg-white py-3.5 active:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <Text className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Sign out
            </Text>
          </Pressable>
        </View>
      </KeyboardAwareScrollView>
    </ScreenShell>
  );
}
