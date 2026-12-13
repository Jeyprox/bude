import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Switch, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Card, Chip, Input, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

const POINT_PRESETS = [5, 10, 15, 25, 40] as const;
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

  const existingChore = choreId
    ? overview?.chores.find((chore) => chore.id === choreId)
    : undefined;

  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [pointsOverride, setPointsOverride] = useState<string | null>(null);
  const [intervalOverride, setIntervalOverride] = useState<string | null>(null);
  const [assigneeOverride, setAssigneeOverride] = useState<Id<'users'> | null | undefined>(
    undefined,
  );
  const [dueNow, setDueNow] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (myFlat === undefined || overview === undefined) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (myFlat === null) {
    return null;
  }

  const { flat, members } = myFlat;
  const isEditing = existingChore !== undefined;

  const title = titleOverride ?? existingChore?.title ?? '';
  const pointsText = pointsOverride ?? String(existingChore?.points ?? 10);
  const intervalText = intervalOverride ?? String(existingChore?.intervalDays ?? 7);
  const assignedTo: Id<'users'> | undefined =
    assigneeOverride === undefined ? existingChore?.assignedTo : (assigneeOverride ?? undefined);

  const parsedPoints = Number.parseInt(pointsText, 10);
  const parsedInterval = Number.parseInt(intervalText, 10);
  const validPoints = Number.isInteger(parsedPoints) && parsedPoints >= 1 && parsedPoints <= 500;
  const validInterval =
    Number.isInteger(parsedInterval) && parsedInterval >= 1 && parsedInterval <= 365;
  const canSubmit = !pending && title.trim().length > 0 && validPoints && validInterval;

  async function handleSave() {
    if (!canSubmit) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      if (existingChore) {
        await updateChore({
          choreId: existingChore.id,
          title: title.trim(),
          points: parsedPoints,
          intervalDays: parsedInterval,
          assignedTo,
        });
      } else {
        await createChore({
          flatId: flat.id,
          title: title.trim(),
          points: parsedPoints,
          intervalDays: parsedInterval,
          assignedTo,
          dueNow,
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
      'Past completion points will remain in fairness history.',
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
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingBottom: 36, gap: 16 }}
      >
        <View className="flex-row items-center justify-between">
          <Text className="text-2xl font-bold tracking-tight text-ink">
            {isEditing ? 'Edit chore' : 'New chore'}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8}>
            <Text className="text-sm font-semibold text-ink-muted">Cancel</Text>
          </Pressable>
        </View>

        <Card>
          <SectionLabel>Task title</SectionLabel>
          <Input
            value={title}
            onChangeText={setTitleOverride}
            placeholder="e.g. Clean bathroom"
            autoFocus={!isEditing}
            editable={!pending}
            className="mt-2"
          />

          <SectionLabel className="mt-4">Points</SectionLabel>
          <View className="mt-2 flex-row flex-wrap gap-2">
            {POINT_PRESETS.map((preset) => (
              <Chip
                key={preset}
                label={`${preset} pts`}
                selected={parsedPoints === preset}
                onPress={() => setPointsOverride(String(preset))}
              />
            ))}
          </View>
          <Input
            value={pointsText}
            onChangeText={(text) => setPointsOverride(text.replace(/[^0-9]/g, ''))}
            placeholder="Custom points (1-500)"
            keyboardType="number-pad"
            editable={!pending}
            className="mt-2 py-2.5"
          />

          <SectionLabel className="mt-4">Repeat every (days)</SectionLabel>
          <View className="mt-2 flex-row flex-wrap gap-2">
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
            placeholder="Custom interval in days (1-365)"
            keyboardType="number-pad"
            editable={!pending}
            className="mt-2 py-2.5"
          />

          <SectionLabel className="mt-4">Optional assignee</SectionLabel>
          <View className="mt-2 flex-row flex-wrap gap-2">
            <Chip
              label="Anyone"
              selected={assignedTo === undefined}
              onPress={() => setAssigneeOverride(null)}
            />
            {members.map((member) => (
              <Chip
                key={member.membershipId}
                label={member.name ?? `@${member.username}`}
                selected={assignedTo === member.userId}
                onPress={() => setAssigneeOverride(member.userId)}
              />
            ))}
          </View>

          {!isEditing ? (
            <View className="mt-4 flex-row items-center justify-between border-t border-border pt-4">
              <View className="flex-1 pr-4">
                <Text className="text-sm font-semibold text-ink">Due immediately</Text>
                <Text className="text-xs text-ink-muted">
                  Show in Due & Overdue right away so someone can claim it.
                </Text>
              </View>
              <Switch value={dueNow} disabled={pending} onValueChange={setDueNow} />
            </View>
          ) : null}

          {error ? (
            <View className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5">
              <Text className="text-sm font-medium text-danger">{error}</Text>
            </View>
          ) : null}

          <Button
            label={isEditing ? 'Save changes' : 'Create chore'}
            loading={pending}
            disabled={!canSubmit}
            onPress={() => void handleSave()}
            className="mt-5"
          />

          {isEditing ? (
            <Button
              label="Delete chore"
              icon={<Trash2 size={17} color={colors.danger} strokeWidth={2} />}
              variant="danger"
              disabled={pending}
              onPress={handleDelete}
              className="mt-3"
            />
          ) : null}
        </Card>
      </KeyboardAwareScrollView>
    </View>
  );
}
