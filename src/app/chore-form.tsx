import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Clock, Flame, Repeat, StickyNote, Trash2, Users } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import {
  Avatar,
  Button,
  Card,
  Chip,
  NativeMenuPicker,
  SectionLabel,
  SheetContainer,
  SheetHeader,
} from '@/components/ui';
import type { NativeMenuPickerOption } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

type ScheduleType = 'recurring' | 'anytime' | 'one_off';
type AssignmentMode = 'open' | 'rotating' | 'fixed';

const BASE_POINT_PRESETS = [1, 2, 3, 5, 10] as const;

const REPEAT_MENU_OPTIONS: readonly {
  value: string;
  label: string;
  scheduleType: ScheduleType;
  intervalDays?: number;
}[] = [
  { value: 'd7', label: 'Weekly', scheduleType: 'recurring', intervalDays: 7 },
  { value: 'd1', label: 'Daily', scheduleType: 'recurring', intervalDays: 1 },
  { value: 'd3', label: 'Every 3 days', scheduleType: 'recurring', intervalDays: 3 },
  { value: 'd14', label: 'Every 2 weeks', scheduleType: 'recurring', intervalDays: 14 },
  { value: 'd30', label: 'Monthly', scheduleType: 'recurring', intervalDays: 30 },
  { value: 'anytime', label: 'Anytime', scheduleType: 'anytime' },
  { value: 'one_off', label: 'One-off', scheduleType: 'one_off' },
  { value: 'custom', label: 'Custom…', scheduleType: 'recurring' },
];

const QUICK_TEMPLATES: readonly {
  label: string;
  title: string;
  scheduleType: ScheduleType;
  intervalDays?: number;
  points: number;
  assignmentMode: AssignmentMode;
}[] = [
  {
    label: 'Trash',
    title: 'Take out trash',
    scheduleType: 'anytime',
    points: 1,
    assignmentMode: 'open',
  },
  {
    label: 'Dishwasher',
    title: 'Empty dishwasher',
    scheduleType: 'anytime',
    points: 1,
    assignmentMode: 'open',
  },
  {
    label: 'Kitchen',
    title: 'Clean kitchen',
    scheduleType: 'recurring',
    intervalDays: 7,
    points: 3,
    assignmentMode: 'rotating',
  },
  {
    label: 'Bathroom',
    title: 'Clean bathroom',
    scheduleType: 'recurring',
    intervalDays: 7,
    points: 5,
    assignmentMode: 'rotating',
  },
  {
    label: 'Vacuum',
    title: 'Vacuum hallway',
    scheduleType: 'recurring',
    intervalDays: 7,
    points: 3,
    assignmentMode: 'rotating',
  },
];

export default function ChoreFormModal() {
  const colors = useThemeColors();
  const { t } = useTranslation();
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
  const [noteOverride, setNoteOverride] = useState<string | null>(null);
  const [scheduleOverride, setScheduleOverride] = useState<ScheduleType | null>(null);
  const [intervalOverride, setIntervalOverride] = useState<string | null>(null);
  const [customIntervalMode, setCustomIntervalMode] = useState(false);
  const [pointsOverride, setPointsOverride] = useState<number | null>(null);
  const [assignmentOverride, setAssignmentOverride] = useState<AssignmentMode | null>(null);
  const [assignedToOverride, setAssignedToOverride] = useState<Id<'users'> | null | undefined>(
    undefined,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (myFlat === undefined || (choreId && overview === undefined)) {
    return (
      <SheetContainer>
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" />
        </View>
      </SheetContainer>
    );
  }

  if (myFlat === null) {
    return null;
  }

  const isEditing = Boolean(existingChore);
  const title = titleOverride ?? existingChore?.title ?? '';
  const note = noteOverride ?? existingChore?.note ?? '';
  const scheduleType: ScheduleType = scheduleOverride ?? existingChore?.scheduleType ?? 'recurring';
  const intervalText = intervalOverride ?? String(existingChore?.intervalDays ?? 7);
  const points = pointsOverride ?? existingChore?.points ?? 3;
  const defaultAssignment: AssignmentMode = scheduleType === 'recurring' ? 'rotating' : 'open';
  const assignmentMode: AssignmentMode =
    assignmentOverride ?? existingChore?.assignmentMode ?? defaultAssignment;
  const assignedTo: Id<'users'> | undefined =
    assignedToOverride === undefined
      ? existingChore?.assignedTo
      : (assignedToOverride ?? undefined);

  const parsedInterval = Number.parseInt(intervalText, 10);
  const effectiveFixedAssignee =
    assignmentMode === 'fixed' ? (assignedTo ?? myFlat.members[0]?.userId) : assignedTo;

  const intervalValid =
    scheduleType !== 'recurring' ||
    (Number.isInteger(parsedInterval) && parsedInterval >= 1 && parsedInterval <= 365);

  const pointChoices: number[] = BASE_POINT_PRESETS.includes(
    points as (typeof BASE_POINT_PRESETS)[number],
  )
    ? [...BASE_POINT_PRESETS]
    : [...BASE_POINT_PRESETS, points].sort((a, b) => a - b);

  const canSubmit =
    !pending &&
    title.trim().length > 0 &&
    intervalValid &&
    (assignmentMode !== 'fixed' || effectiveFixedAssignee !== undefined);

  const matchingRepeatOption =
    scheduleType === 'anytime'
      ? 'anytime'
      : scheduleType === 'one_off'
        ? 'one_off'
        : !customIntervalMode
          ? (REPEAT_MENU_OPTIONS.find(
              (opt) => opt.scheduleType === 'recurring' && opt.intervalDays === parsedInterval,
            )?.value ?? 'custom')
          : 'custom';

  const showCustomInterval = scheduleType === 'recurring' && matchingRepeatOption === 'custom';

  const whoMenuValue =
    assignmentMode === 'open'
      ? 'open'
      : assignmentMode === 'rotating'
        ? 'rotating'
        : `user:${effectiveFixedAssignee ?? ''}`;

  const whoMenuOptions: NativeMenuPickerOption[] = [
    { value: 'rotating', label: t('chores.form.assignRotating') },
    { value: 'open', label: t('chores.form.assignOpen') },
    ...myFlat.members.map((member) => ({
      value: `user:${member.userId}`,
      label: member.name ?? `@${member.username}`,
    })),
  ];

  function handleSelectRepeat(nextValue: string) {
    if (nextValue === 'custom') {
      setScheduleOverride('recurring');
      setCustomIntervalMode(true);
      return;
    }
    const opt = REPEAT_MENU_OPTIONS.find((item) => item.value === nextValue);
    if (!opt) return;
    setScheduleOverride(opt.scheduleType);
    setCustomIntervalMode(false);
    if (opt.intervalDays !== undefined) {
      setIntervalOverride(String(opt.intervalDays));
    }
    if (!assignmentOverride && !existingChore) {
      setAssignmentOverride(opt.scheduleType === 'recurring' ? 'rotating' : 'open');
    }
  }

  function handleSelectWho(nextValue: string) {
    if (nextValue === 'open') {
      setAssignmentOverride('open');
      setAssignedToOverride(null);
      return;
    }
    if (nextValue === 'rotating') {
      setAssignmentOverride('rotating');
      setAssignedToOverride(null);
      return;
    }
    if (nextValue.startsWith('user:')) {
      const uid = nextValue.slice('user:'.length) as Id<'users'>;
      setAssignmentOverride('fixed');
      setAssignedToOverride(uid);
    }
  }

  function applyTemplate(tpl: (typeof QUICK_TEMPLATES)[number]) {
    void Haptics.selectionAsync();
    setTitleOverride(tpl.title);
    setScheduleOverride(tpl.scheduleType);
    if (tpl.intervalDays !== undefined) {
      setIntervalOverride(String(tpl.intervalDays));
      setCustomIntervalMode(false);
    }
    setPointsOverride(tpl.points);
    setAssignmentOverride(tpl.assignmentMode);
    setAssignedToOverride(null);
  }

  async function handleSave() {
    if (!canSubmit || !flatId) return;
    setPending(true);
    setError(null);
    try {
      const normalizedAssignedTo = assignmentMode === 'open' ? undefined : effectiveFixedAssignee;

      if (existingChore) {
        await updateChore({
          choreId: existingChore.id,
          title: title.trim(),
          note: note.trim(),
          points,
          scheduleType,
          intervalDays: scheduleType === 'recurring' ? parsedInterval : undefined,
          assignmentMode,
          assignedTo: normalizedAssignedTo,
        });
      } else {
        await createChore({
          flatId,
          title: title.trim(),
          note: note.trim() || undefined,
          points,
          scheduleType,
          intervalDays: scheduleType === 'recurring' ? parsedInterval : undefined,
          assignmentMode,
          assignedTo: normalizedAssignedTo,
          dueNow: scheduleType === 'recurring',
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
    if (!existingChore || pending) return;
    Alert.alert(
      `Delete "${existingChore.title}"?`,
      'The chore will be removed, while past points and history stay intact.',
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

  function handleSnooze(days: number) {
    if (!existingChore || pending) return;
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
  }

  return (
    <SheetContainer>
      <SheetHeader
        title={isEditing ? t('modals.editChore') : t('modals.newChore')}
        canSave={canSubmit}
        saving={pending}
        saveLabel={t('common.save')}
        onSave={() => void handleSave()}
      />

      <KeyboardAwareScrollView
        className="flex-1"
        bottomOffset={24}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 18 }}
      >
        {/* Hero Title Card */}
        <View>
          <Card padded={false} className="px-4 py-3">
            <TextInput
              value={title}
              onChangeText={setTitleOverride}
              placeholder={t('chores.form.titlePlaceholder')}
              placeholderTextColor={colors.inkMuted}
              autoFocus={!isEditing}
              editable={!pending}
              style={{ paddingHorizontal: 0, paddingVertical: 2 }}
              className="text-[18px] font-medium text-ink"
            />
          </Card>

          {!isEditing && title.trim().length === 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              className="-mx-5 mt-2.5"
              contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
            >
              {QUICK_TEMPLATES.map((tpl) => (
                <Chip key={tpl.label} label={tpl.label} onPress={() => applyTemplate(tpl)} />
              ))}
            </ScrollView>
          ) : null}
        </View>

        {/* Apple Calendar-style Grouped Card (Native Pull-Down Menus, Zero Accordions) */}
        <Card padded={false} className="overflow-hidden">
          {/* Repeat Row */}
          <View className="h-13 flex-row items-center justify-between px-4">
            <View className="flex-row items-center gap-2.5">
              <Repeat size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">{t('chores.form.schedule')}</Text>
            </View>
            <NativeMenuPicker
              title={t('chores.form.schedule')}
              value={matchingRepeatOption}
              options={REPEAT_MENU_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }))}
              disabled={pending}
              onChange={handleSelectRepeat}
            />
          </View>

          {showCustomInterval ? (
            <View className="flex-row items-center justify-between border-t border-border/60 bg-surface-muted/35 px-4 py-2.5">
              <Text className="text-sm text-ink-muted">Repeat interval</Text>
              <View className="flex-row items-center gap-2">
                <Text className="text-sm text-ink-muted">Every</Text>
                <TextInput
                  value={intervalText}
                  onChangeText={(text) => setIntervalOverride(text.replace(/[^0-9]/g, ''))}
                  keyboardType="number-pad"
                  editable={!pending}
                  className="w-14 rounded-lg bg-surface px-2.5 py-1 text-center text-[14px] font-semibold text-ink"
                />
                <Text className="text-sm text-ink-muted">days</Text>
              </View>
            </View>
          ) : null}

          {/* Effort Row */}
          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Flame size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">{t('chores.form.effort')}</Text>
            </View>
            <View className="flex-row items-center gap-1.5">
              {pointChoices.map((pts) => {
                const selected = points === pts;
                return (
                  <Pressable
                    key={pts}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setPointsOverride(pts);
                    }}
                    className={`min-w-[34px] items-center justify-center rounded-full px-2.5 py-1.5 active:opacity-75 ${
                      selected ? 'bg-accent' : 'bg-surface-muted'
                    }`}
                  >
                    <Text
                      className={`text-xs font-semibold tabular-nums ${
                        selected ? 'text-white' : 'text-ink-muted'
                      }`}
                    >
                      {pts}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Who Row */}
          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Users size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">
                {t('chores.form.assignment')}
              </Text>
            </View>
            <NativeMenuPicker
              title={t('chores.form.assignment')}
              value={whoMenuValue}
              options={whoMenuOptions}
              disabled={pending}
              onChange={handleSelectWho}
            />
          </View>

          {/* Note Row */}
          <View className="h-13 flex-row items-center gap-2.5 border-t border-border px-4">
            <StickyNote size={16} color={colors.inkMuted} strokeWidth={2} />
            <TextInput
              value={note}
              onChangeText={setNoteOverride}
              placeholder={t('chores.form.notePlaceholder')}
              placeholderTextColor={colors.inkMuted}
              editable={!pending}
              style={{ paddingHorizontal: 0, paddingVertical: 2 }}
              className="flex-1 text-[15px] text-ink"
            />
          </View>
        </Card>

        {/* Snooze Row (Edit Recurring Only) */}
        {isEditing && existingChore && scheduleType === 'recurring' ? (
          <Card padded={false} className="h-13 flex-row items-center justify-between px-4">
            <View className="flex-row items-center gap-2">
              <Clock size={15} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-sm font-medium text-ink">Snooze</Text>
            </View>
            <View className="flex-row items-center gap-1.5">
              {([1, 2, 3, 7] as const).map((days) => (
                <Pressable
                  key={days}
                  accessibilityRole="button"
                  disabled={pending}
                  onPress={() => handleSnooze(days)}
                  className="rounded-full bg-surface-muted px-2.5 py-1 active:opacity-70"
                >
                  <Text className="text-xs font-semibold text-ink tabular-nums">
                    +{days === 7 ? '1w' : `${days}d`}
                  </Text>
                </Pressable>
              ))}
            </View>
          </Card>
        ) : null}

        {/* Compact 30-day Tally Strip (Edit Only) */}
        {existingChore && existingChore.tallies.length > 0 ? (
          <View>
            <SectionLabel className="mb-1.5 px-1">Completed recently</SectionLabel>
            <Card className="flex-row flex-wrap items-center gap-4 py-3">
              {existingChore.tallies.map((entry) => (
                <View key={entry.userId} className="flex-row items-center gap-1.5">
                  <Avatar
                    name={entry.name}
                    username={entry.username}
                    color={entry.avatarColor}
                    size="sm"
                  />
                  <Text className="text-sm font-medium text-ink">{entry.name}</Text>
                  <Text className="text-xs font-semibold text-accent tabular-nums">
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

        {isEditing ? (
          <Button
            label="Delete chore"
            icon={<Trash2 size={15} color={colors.danger} strokeWidth={2} />}
            variant="destructive-outline"
            size="sm"
            disabled={pending}
            onPress={handleDelete}
            className="py-2.5"
          />
        ) : null}
      </KeyboardAwareScrollView>
    </SheetContainer>
  );
}
