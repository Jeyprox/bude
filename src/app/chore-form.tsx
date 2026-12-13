import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Switch, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Card, Chip, Input, SectionLabel, SegmentedControl } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

type ScheduleType = 'recurring' | 'anytime' | 'one_off';
type AssignmentMode = 'open' | 'rotating' | 'fixed';

const SCHEDULE_OPTIONS = [
  { value: 'recurring', label: 'Recurring' },
  { value: 'anytime', label: 'Anytime' },
  { value: 'one_off', label: 'One-off' },
] as const;

const ASSIGNMENT_OPTIONS = [
  { value: 'open', label: 'Anyone' },
  { value: 'rotating', label: 'Rotating' },
  { value: 'fixed', label: 'Fixed' },
] as const;

const POINT_PRESETS = [1, 5, 10, 15, 25] as const;
const INTERVAL_PRESETS = [
  { days: 1, label: 'Daily' },
  { days: 3, label: '3d' },
  { days: 7, label: 'Weekly' },
  { days: 14, label: '2w' },
  { days: 30, label: 'Monthly' },
] as const;

export default function ChoreFormModal() {
  const colors = useThemeColors();
  const params = useLocalSearchParams<{ choreId?: string }>();
  const choreId = typeof params.choreId === 'string' ? (params.choreId as Id<'chores'>) : undefined;

  const myFlat = useQuery(api.flats.getMyFlat);
  const flatId = myFlat?.flat.id;
  const overview = useQuery(api.chores.getOverview, flatId ? { flatId } : 'skip');

  const createChore = useMutation(api.chores.createChore);
  const updateChore = useMutation(api.chores.updateChore);
  const removeChore = useMutation(api.chores.removeChore);
  const snoozeChore = useMutation(api.chores.snoozeChore);

  const existingChore = choreId
    ? overview?.chores.find((chore) => chore.id === choreId)
    : undefined;

  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [scheduleOverride, setScheduleOverride] = useState<ScheduleType | null>(null);
  const [pointsOverride, setPointsOverride] = useState<string | null>(null);
  const [intervalOverride, setIntervalOverride] = useState<string | null>(null);
  const [assignmentOverride, setAssignmentOverride] = useState<AssignmentMode | null>(null);
  const [assignedToOverride, setAssignedToOverride] = useState<Id<'users'> | null | undefined>(
    undefined,
  );
  const [dueNow, setDueNow] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (myFlat === undefined || (choreId && overview === undefined)) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (myFlat === null) {
    return null;
  }

  const isEditing = Boolean(existingChore);
  const title = titleOverride ?? existingChore?.title ?? '';
  const scheduleType: ScheduleType = scheduleOverride ?? existingChore?.scheduleType ?? 'recurring';
  const pointsText = pointsOverride ?? String(existingChore?.points ?? 10);
  const intervalText = intervalOverride ?? String(existingChore?.intervalDays ?? 7);
  const assignmentMode: AssignmentMode =
    assignmentOverride ?? existingChore?.assignmentMode ?? 'open';
  const assignedTo: Id<'users'> | undefined =
    assignedToOverride === undefined
      ? existingChore?.assignedTo
      : (assignedToOverride ?? undefined);

  const parsedPoints = Number.parseInt(pointsText, 10);
  const parsedInterval = Number.parseInt(intervalText, 10);
  const effectiveFixedAssignee =
    assignmentMode === 'fixed' ? (assignedTo ?? myFlat.members[0]?.userId) : assignedTo;

  const intervalValid =
    scheduleType !== 'recurring' ||
    (Number.isInteger(parsedInterval) && parsedInterval >= 1 && parsedInterval <= 365);

  const canSubmit =
    !pending &&
    title.trim().length > 0 &&
    Number.isInteger(parsedPoints) &&
    parsedPoints >= 1 &&
    parsedPoints <= 500 &&
    intervalValid &&
    (assignmentMode !== 'fixed' || effectiveFixedAssignee !== undefined);

  async function handleSave() {
    if (!canSubmit || !flatId) {
      return;
    }
    setPending(true);
    setError(null);

    const payloadAssignee =
      assignmentMode === 'open'
        ? undefined
        : assignmentMode === 'fixed'
          ? effectiveFixedAssignee
          : assignedTo;

    try {
      if (existingChore) {
        await updateChore({
          choreId: existingChore.id,
          title: title.trim(),
          points: parsedPoints,
          scheduleType,
          intervalDays: scheduleType === 'recurring' ? parsedInterval : undefined,
          assignmentMode,
          assignedTo: payloadAssignee,
        });
      } else {
        await createChore({
          flatId,
          title: title.trim(),
          points: parsedPoints,
          scheduleType,
          intervalDays: scheduleType === 'recurring' ? parsedInterval : undefined,
          assignmentMode,
          assignedTo: payloadAssignee,
          dueNow: scheduleType === 'recurring' ? dueNow : undefined,
        });
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not save chore.'));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPending(false);
    }
  }

  function handleDelete() {
    if (!existingChore) {
      return;
    }
    Alert.alert(
      `Delete "${existingChore.title}"?`,
      'Past points earned from this chore will stay in your fairness balance.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setPending(true);
              try {
                await removeChore({ choreId: existingChore.id });
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                router.back();
              } catch (err) {
                setError(extractConvexErrorMessage(err, 'Could not delete chore.'));
                setPending(false);
              }
            })();
          },
        },
      ],
    );
  }

  return (
    <View className="flex-1 bg-canvas pb-safe">
      <KeyboardAwareScrollView
        bottomOffset={24}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}
      >
        <View className="flex-row items-center justify-between">
          <Text className="text-2xl font-bold tracking-tight text-ink">
            {isEditing ? 'Edit chore' : 'New chore'}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={10}>
            <Text className="text-base font-medium text-ink-muted">Cancel</Text>
          </Pressable>
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Task name</SectionLabel>
          <Input
            value={title}
            onChangeText={setTitleOverride}
            placeholder="e.g. Empty dishwasher, Clean bathroom"
            editable={!pending}
            className="bg-surface"
          />
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Schedule</SectionLabel>
          <SegmentedControl
            options={SCHEDULE_OPTIONS}
            value={scheduleType}
            onChange={(next) => {
              setScheduleOverride(next);
              if (next === 'anytime' && pointsOverride === null && !isEditing) {
                setPointsOverride('5');
              }
            }}
          />
          <Text className="mt-1.5 px-1 text-xs text-ink-muted">
            {scheduleType === 'recurring'
              ? 'Repeats on a timer and surfaces in Due now when it needs attention.'
              : scheduleType === 'anytime'
                ? 'No due date — tap + whenever someone does it to track tallies and points.'
                : 'Completes once and archives itself while keeping the earned points.'}
          </Text>
        </View>

        {scheduleType === 'recurring' ? (
          <View>
            <SectionLabel className="mb-1.5 px-1">Repeat interval (days)</SectionLabel>
            <View className="flex-row flex-wrap gap-2">
              {INTERVAL_PRESETS.map((preset) => (
                <Chip
                  key={preset.days}
                  label={preset.label}
                  selected={parsedInterval === preset.days}
                  onPress={() => setIntervalOverride(String(preset.days))}
                />
              ))}
            </View>
            <Input
              value={intervalText}
              onChangeText={(text) => setIntervalOverride(text.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              placeholder="Days"
              editable={!pending}
              className="mt-2.5 bg-surface py-2.5"
            />
          </View>
        ) : null}

        <View>
          <SectionLabel className="mb-1.5 px-1">Points</SectionLabel>
          <View className="flex-row flex-wrap gap-2">
            {POINT_PRESETS.map((preset) => (
              <Chip
                key={preset}
                label={`+${preset}`}
                selected={parsedPoints === preset}
                onPress={() => setPointsOverride(String(preset))}
              />
            ))}
          </View>
          <Input
            value={pointsText}
            onChangeText={(text) => setPointsOverride(text.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            placeholder="Custom points (1–500)"
            editable={!pending}
            className="mt-2.5 bg-surface py-2.5"
          />
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Assignment</SectionLabel>
          <SegmentedControl
            options={ASSIGNMENT_OPTIONS}
            value={assignmentMode}
            onChange={(next) => {
              setAssignmentOverride(next);
              if (next === 'open') {
                setAssignedToOverride(null);
              } else if (next === 'rotating' && !isEditing) {
                setAssignedToOverride(null);
              }
            }}
          />
          <Text className="mt-1.5 px-1 text-xs text-ink-muted">
            {assignmentMode === 'open'
              ? 'Open to anyone in the flat.'
              : assignmentMode === 'rotating'
                ? 'Smart rotation picks whoever has the lightest load and fewest recent points.'
                : 'Always assigned to one roommate.'}
          </Text>

          {assignmentMode !== 'open' ? (
            <View className="mt-3 flex-row flex-wrap gap-2">
              {assignmentMode === 'rotating' ? (
                <Chip
                  label="Smart pick"
                  selected={assignedTo === undefined}
                  onPress={() => setAssignedToOverride(null)}
                />
              ) : null}
              {myFlat.members.map((member) => {
                const isSelected =
                  assignmentMode === 'fixed'
                    ? effectiveFixedAssignee === member.userId
                    : assignedTo === member.userId;
                return (
                  <Chip
                    key={member.membershipId}
                    label={member.name ?? `@${member.username}`}
                    selected={isSelected}
                    onPress={() => setAssignedToOverride(member.userId)}
                  />
                );
              })}
            </View>
          ) : null}
        </View>

        {!isEditing && scheduleType === 'recurring' ? (
          <Card className="flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="text-[15px] font-medium text-ink">Due immediately</Text>
              <Text className="mt-0.5 text-xs text-ink-muted">
                Show in Due now right away so someone can claim it.
              </Text>
            </View>
            <Switch
              value={dueNow}
              disabled={pending}
              trackColor={{ false: colors.surfaceMuted, true: colors.accent }}
              onValueChange={setDueNow}
            />
          </Card>
        ) : null}

        {isEditing && existingChore && scheduleType === 'recurring' ? (
          <View>
            <SectionLabel className="mb-1.5 px-1">Snooze due date</SectionLabel>
            <View className="flex-row flex-wrap gap-2">
              {([1, 2, 3, 7] as const).map((days) => (
                <Chip
                  key={days}
                  label={`+${days} ${days === 1 ? 'day' : 'days'}`}
                  onPress={() => {
                    if (pending) return;
                    setPending(true);
                    setError(null);
                    void (async () => {
                      try {
                        await snoozeChore({ choreId: existingChore.id, days });
                        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                        router.back();
                      } catch (err) {
                        setError(extractConvexErrorMessage(err, 'Could not snooze chore.'));
                        setPending(false);
                      }
                    })();
                  }}
                />
              ))}
            </View>
          </View>
        ) : null}

        {existingChore && existingChore.tallies.length > 0 ? (
          <View>
            <SectionLabel className="mb-1.5 px-1">Tally (last 30 days)</SectionLabel>
            <Card padded={false} className="px-4 py-1">
              {existingChore.tallies.map((entry, idx) => (
                <View
                  key={entry.userId}
                  className={`flex-row items-center justify-between py-2.5 ${
                    idx > 0 ? 'border-t border-border' : ''
                  }`}
                >
                  <Text className="text-sm font-medium text-ink">{entry.name}</Text>
                  <Text className="text-sm font-semibold text-accent tabular-nums">
                    {entry.count}×
                  </Text>
                </View>
              ))}
            </Card>
          </View>
        ) : null}

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        <View className="gap-2.5">
          <Button
            label={isEditing ? 'Save changes' : 'Create chore'}
            loading={pending}
            disabled={!canSubmit}
            onPress={() => void handleSave()}
          />

          {isEditing ? (
            <Button
              label="Delete chore"
              icon={<Trash2 size={17} color={colors.danger} strokeWidth={2} />}
              variant="danger"
              disabled={pending}
              onPress={handleDelete}
            />
          ) : null}
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
