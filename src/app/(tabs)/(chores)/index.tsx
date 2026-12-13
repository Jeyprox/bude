import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { Stack, router } from 'expo-router';
import {
  CheckCheck,
  ChevronRight,
  Clock,
  MoreHorizontal,
  Plane,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import { ScreenShell } from '@/components/screen-shell';
import {
  AndroidMenuSheet,
  Avatar,
  Button,
  Card,
  SectionLabel,
  SegmentedControl,
  TabScreenSkeleton,
  useToast,
} from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { formatIntervalDays, formatRelativeTime, getChoreUrgency } from '@/domain/chores/fairness';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useCachedQueryData } from '@/lib/query-cache';
import { useThemeColors } from '@/lib/theme';

type ChoresTabView = 'tasks' | 'balance' | 'history';

const STARTER_CHORES = [
  {
    titleKey: 'chores.starters.trash' as const,
    points: 1,
    scheduleType: 'anytime' as const,
    assignmentMode: 'open' as const,
  },
  {
    titleKey: 'chores.starters.dishwasher' as const,
    points: 1,
    scheduleType: 'anytime' as const,
    assignmentMode: 'open' as const,
  },
  {
    titleKey: 'chores.starters.kitchen' as const,
    points: 3,
    scheduleType: 'recurring' as const,
    intervalDays: 7,
    assignmentMode: 'rotating' as const,
  },
  {
    titleKey: 'chores.starters.bathroom' as const,
    points: 5,
    scheduleType: 'recurring' as const,
    intervalDays: 7,
    assignmentMode: 'rotating' as const,
  },
];

interface MemberInfo {
  userId: Id<'users'>;
  username: string;
  name?: string;
  avatarColor: string;
}

interface ChoreOverviewItem {
  id: Id<'chores'>;
  title: string;
  note?: string;
  points: number;
  scheduleType: 'recurring' | 'anytime' | 'one_off';
  intervalDays?: number;
  assignmentMode: 'open' | 'fixed' | 'rotating';
  assignedTo?: Id<'users'>;
  nextDueAt?: number;
  lastCompletedByName?: string;
  completionCount: number;
  tallies: readonly {
    userId: Id<'users'>;
    name: string;
    username: string;
    avatarColor: string;
    count: number;
  }[];
}

export default function ChoresScreen() {
  const colors = useThemeColors();
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const tabOptions = [
    { value: 'tasks', label: t('chores.tabs.tasks') },
    { value: 'balance', label: t('chores.tabs.balance') },
    { value: 'history', label: t('chores.tabs.history') },
  ] as const;
  const { showToast } = useToast();
  const liveFlat = useQuery(api.flats.getMyFlat);
  const liveMe = useQuery(api.users.me);
  const myFlat = useCachedQueryData('flats:myFlat', liveFlat);
  const me = useCachedQueryData('users:me', liveMe);
  const flatId = myFlat?.flat.id;

  const liveOverview = useQuery(api.chores.getOverview, flatId ? { flatId } : 'skip');
  const overview = useCachedQueryData(flatId ? `chores:overview:${flatId}` : null, liveOverview);
  const completeChore = useMutation(api.chores.completeChore);
  const undoChoreLog = useMutation(api.chores.undoChoreLog);
  const snoozeChore = useMutation(api.chores.snoozeChore);
  const createChore = useMutation(api.chores.createChore);
  const resetFairness = useMutation(api.chores.resetFairness);

  const [activeView, setActiveView] = useState<ChoresTabView>('tasks');
  const [androidMenuOpen, setAndroidMenuOpen] = useState(false);
  const [completingId, setCompletingId] = useState<Id<'chores'> | null>(null);
  const [seedingStarter, setSeedingStarter] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const memberById = useMemo(() => {
    const map = new Map<Id<'users'>, MemberInfo>();
    for (const member of myFlat?.members ?? []) {
      map.set(member.userId, {
        userId: member.userId,
        username: member.username,
        name: member.name,
        avatarColor: member.avatarColor,
      });
    }
    return map;
  }, [myFlat?.members]);

  if (myFlat === undefined || overview === undefined || me === undefined) {
    return (
      <ScreenShell title="Chores">
        <TabScreenSkeleton />
      </ScreenShell>
    );
  }

  if (myFlat === null || me === null) {
    return <ScreenShell title="Chores" subtitle="No active flat." />;
  }

  const { flat } = myFlat;
  const myUserId = me.id;
  const { chores, fairness, recentLogs } = overview;
  const hasAnyPoints = fairness.some(
    (entry) => entry.earnedPoints > 0 || entry.pointsBaseline !== 0,
  );

  const dueChores = chores.filter((chore) => {
    if (chore.scheduleType === 'one_off') {
      return true;
    }
    if (chore.scheduleType === 'recurring' && chore.nextDueAt !== undefined) {
      const status = getChoreUrgency(chore.nextDueAt, nowMs).status;
      return status === 'overdue' || status === 'due_today';
    }
    return false;
  });

  const anytimeChores = chores.filter((chore) => chore.scheduleType === 'anytime');

  const upcomingChores = chores.filter((chore) => {
    if (chore.scheduleType !== 'recurring' || chore.nextDueAt === undefined) {
      return false;
    }
    return getChoreUrgency(chore.nextDueAt, nowMs).status === 'upcoming';
  });

  const maxAbsBalance = Math.max(
    4,
    ...fairness.filter((f) => !f.isAway).map((f) => Math.abs(f.balanceRelativeToAverage)),
  );
  const myFairness = fairness.find((entry) => entry.userId === myUserId);
  const totalFlatPoints = fairness.reduce((sum, entry) => sum + entry.earnedPoints, 0);
  const myBalance = myFairness?.balanceRelativeToAverage ?? 0;
  const pulseHeadline = myFairness?.isAway
    ? t('flat.awayMode')
    : totalFlatPoints === 0
      ? t('chores.pulseTitle')
      : Math.abs(myBalance) <= 2
        ? t('chores.pulseAllEven')
        : myBalance > 0
          ? t('chores.pulseYouAhead', { points: myBalance })
          : t('chores.pulseYouBehind', { points: myBalance });
  const pulseHeadlineColor = myFairness?.isAway
    ? 'text-warning'
    : totalFlatPoints === 0 || Math.abs(myBalance) <= 2
      ? 'text-ink'
      : myBalance > 0
        ? 'text-accent'
        : 'text-warning';
  const activeContributors = fairness.filter((entry) => entry.earnedPoints > 0);

  async function submitCompletion(
    chore: ChoreOverviewItem,
    creditedToUserId?: Id<'users'>,
    creditedName?: string,
  ) {
    setCompletingId(chore.id);
    try {
      const result = await completeChore({
        choreId: chore.id,
        creditedToUserId,
      });
      setNowMs(Date.now());
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const label =
        creditedName !== undefined
          ? t('chores.loggedForToast', {
              title: chore.title,
              name: creditedName,
              points: result.pointsAwarded,
            })
          : t('chores.completedToast', { title: chore.title, points: result.pointsAwarded });
      showToast({
        message: label,
        tone: 'success',
        action: {
          label: t('common.undo'),
          onPress: () => void handleUndo(result.logId),
        },
      });
    } catch (err) {
      Alert.alert(t('common.error'), extractConvexErrorMessage(err, t('chores.completeError')));
    } finally {
      setCompletingId(null);
    }
  }

  async function handleQuickSnooze(chore: ChoreOverviewItem) {
    try {
      await snoozeChore({ choreId: chore.id, days: 1 });
      setNowMs(Date.now());
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      showToast({
        message: t('chores.snoozeToast', { title: chore.title }),
        tone: 'neutral',
      });
    } catch (err) {
      Alert.alert(t('common.error'), extractConvexErrorMessage(err, t('chores.snoozeError')));
    }
  }

  function handleTapComplete(chore: ChoreOverviewItem) {
    if (chore.assignedTo !== undefined && chore.assignedTo !== myUserId) {
      const assigneeId = chore.assignedTo;
      const assignee = memberById.get(assigneeId);
      const assigneeName = assignee
        ? (assignee.name ?? `@${assignee.username}`)
        : t('common.roommate');
      Alert.alert(
        t('chores.assignedAlertTitle', { title: chore.title }),
        t('chores.assignedAlertMessage', { name: assigneeName }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('chores.assignedOtherDidIt', { name: assigneeName }),
            onPress: () => void submitCompletion(chore, assigneeId, assigneeName),
          },
          {
            text: t('chores.assignedIDidIt'),
            onPress: () => void submitCompletion(chore),
          },
        ],
      );
      return;
    }

    void submitCompletion(chore);
  }

  async function handleUndo(logId: Id<'choreLogs'>) {
    try {
      await undoChoreLog({ logId });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      showToast({ message: t('chores.undoToast'), tone: 'neutral' });
    } catch (err) {
      Alert.alert(t('common.error'), extractConvexErrorMessage(err, t('chores.undoError')));
    }
  }

  async function handleAddStarterChores() {
    setSeedingStarter(true);
    try {
      for (const preset of STARTER_CHORES) {
        await createChore({
          flatId: flat.id,
          title: t(preset.titleKey),
          points: preset.points,
          scheduleType: preset.scheduleType,
          intervalDays: preset.scheduleType === 'recurring' ? preset.intervalDays : undefined,
          assignmentMode: preset.assignmentMode,
          dueNow: true,
        });
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      Alert.alert('Error', extractConvexErrorMessage(err, 'Could not add starter chores.'));
    } finally {
      setSeedingStarter(false);
    }
  }

  function handleResetFairness() {
    Alert.alert(t('chores.resetConfirmTitle'), t('chores.resetConfirmMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.reset'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await resetFairness({ flatId: flat.id });
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            } catch (err) {
              Alert.alert(
                t('common.error'),
                extractConvexErrorMessage(err, t('chores.resetError')),
              );
            }
          })();
        },
      },
    ]);
  }

  return (
    <ScreenShell
      title={t('chores.title')}
      rightAction={
        Platform.OS !== 'ios' ? (
          <View className="flex-row items-center gap-3 pr-1">
            {hasAnyPoints ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.more')}
                onPress={() => setAndroidMenuOpen(true)}
                hitSlop={8}
                className="p-1 active:opacity-60"
              >
                <MoreHorizontal size={20} color={colors.ink} strokeWidth={2} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('modals.newChore')}
              onPress={() => router.push('/chore-form')}
              hitSlop={8}
              className="flex-row items-center gap-1 p-1 active:opacity-60"
            >
              <Plus size={20} color={colors.accent} strokeWidth={2.25} />
              <Text className="text-[15px] font-semibold text-accent">{t('common.add')}</Text>
            </Pressable>
          </View>
        ) : undefined
      }
    >
      {Platform.OS === 'ios' ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="plus"
            accessibilityLabel={t('modals.newChore')}
            onPress={() => router.push('/chore-form')}
          >
            {t('common.add')}
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Menu
            hidden={!hasAnyPoints}
            icon="ellipsis"
            title={t('chores.title')}
            accessibilityLabel={t('common.more')}
          >
            <Stack.Toolbar.Label>{t('common.more')}</Stack.Toolbar.Label>
            <Stack.Toolbar.MenuAction
              icon="arrow.counterclockwise"
              destructive
              onPress={handleResetFairness}
            >
              {t('chores.resetScores')}
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      ) : null}

      <ScrollView
        className="flex-1 bg-canvas"
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 20 }}
      >
        {/* Compact Household Pulse */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="View full fairness balance"
          onPress={() => {
            void Haptics.selectionAsync();
            setActiveView('balance');
          }}
          className="active:opacity-80"
        >
          <Card className="p-4">
            <View className="flex-row items-center justify-between gap-3">
              <View className="min-w-0 flex-1">
                <Text className={`text-[17px] font-bold tracking-tight ${pulseHeadlineColor}`}>
                  {pulseHeadline}
                </Text>
                <Text className="mt-0.5 text-xs text-ink-muted">
                  {totalFlatPoints === 0
                    ? t('chores.pulseNoPoints')
                    : t('chores.pointsShort', { count: totalFlatPoints })}
                </Text>
              </View>

              <View className="flex-row items-center gap-1.5">
                <View className="flex-row items-center">
                  {fairness.slice(0, 5).map((entry, idx) => (
                    <View
                      key={entry.userId}
                      style={{
                        marginLeft: idx === 0 ? 0 : -8,
                        borderWidth: 2,
                        borderColor: colors.surface,
                        borderRadius: 999,
                      }}
                    >
                      <Avatar
                        name={entry.name}
                        username={entry.username}
                        color={entry.avatarColor}
                        size="sm"
                      />
                    </View>
                  ))}
                </View>
                <ChevronRight size={16} color={colors.inkMuted} strokeWidth={2} />
              </View>
            </View>

            <View
              style={{ height: 7, borderRadius: 4, gap: 2 }}
              className="mt-3 flex-row overflow-hidden bg-surface-muted"
            >
              {activeContributors.map((entry) => (
                <View
                  key={entry.userId}
                  style={{
                    flex: entry.earnedPoints,
                    height: 7,
                    borderRadius: 3,
                    backgroundColor: entry.avatarColor,
                  }}
                />
              ))}
            </View>
          </Card>
        </Pressable>

        <SegmentedControl options={tabOptions} value={activeView} onChange={setActiveView} />

        {activeView === 'tasks' ? (
          chores.length === 0 ? (
            <Card className="items-center py-8">
              <View className="mb-3 h-11 w-11 items-center justify-center rounded-full bg-surface-muted">
                <CheckCheck size={20} color={colors.inkMuted} strokeWidth={1.75} />
              </View>
              <Text className="text-base font-semibold text-ink">{t('chores.emptyTitle')}</Text>
              <Text className="mt-1 text-center text-sm text-ink-muted">
                {t('chores.emptySubtitle')}
              </Text>
              <View className="mt-4 w-full flex-row gap-2.5">
                <Button
                  label={t('chores.addStarterChores')}
                  variant="secondary"
                  size="sm"
                  loading={seedingStarter}
                  onPress={() => void handleAddStarterChores()}
                  className="flex-1"
                />
                <Button
                  label={t('modals.newChore')}
                  size="sm"
                  onPress={() => router.push('/chore-form')}
                  className="flex-1"
                />
              </View>
            </Card>
          ) : (
            <>
              {dueChores.length > 0 ? (
                <View>
                  <SectionLabel className="mb-2 px-1">
                    {t('chores.dueNowSection')} ({dueChores.length})
                  </SectionLabel>
                  <Card padded={false} className="overflow-hidden">
                    {dueChores.map((chore, idx) => (
                      <ChoreRow
                        key={chore.id}
                        chore={chore}
                        nowMs={nowMs}
                        myUserId={me.id}
                        assignee={chore.assignedTo ? memberById.get(chore.assignedTo) : undefined}
                        showDivider={idx > 0}
                        completing={completingId === chore.id}
                        onComplete={() => handleTapComplete(chore)}
                        onSnooze={
                          chore.scheduleType === 'recurring'
                            ? () => void handleQuickSnooze(chore)
                            : undefined
                        }
                        onEdit={() =>
                          router.push({ pathname: '/chore-form', params: { choreId: chore.id } })
                        }
                      />
                    ))}
                  </Card>
                </View>
              ) : null}

              {anytimeChores.length > 0 ? (
                <View>
                  <SectionLabel className="mb-2 px-1">
                    {t('chores.anytimeSection')} ({anytimeChores.length})
                  </SectionLabel>
                  <Card padded={false} className="overflow-hidden">
                    {anytimeChores.map((chore, idx) => (
                      <ChoreRow
                        key={chore.id}
                        chore={chore}
                        nowMs={nowMs}
                        myUserId={me.id}
                        assignee={chore.assignedTo ? memberById.get(chore.assignedTo) : undefined}
                        showDivider={idx > 0}
                        completing={completingId === chore.id}
                        onComplete={() => handleTapComplete(chore)}
                        onSnooze={
                          chore.scheduleType === 'recurring'
                            ? () => void handleQuickSnooze(chore)
                            : undefined
                        }
                        onEdit={() =>
                          router.push({ pathname: '/chore-form', params: { choreId: chore.id } })
                        }
                      />
                    ))}
                  </Card>
                </View>
              ) : null}

              {upcomingChores.length > 0 ? (
                <View>
                  <SectionLabel className="mb-2 px-1">
                    {t('chores.upcomingSection')} ({upcomingChores.length})
                  </SectionLabel>
                  <Card padded={false} className="overflow-hidden">
                    {upcomingChores.map((chore, idx) => (
                      <ChoreRow
                        key={chore.id}
                        chore={chore}
                        nowMs={nowMs}
                        myUserId={me.id}
                        assignee={chore.assignedTo ? memberById.get(chore.assignedTo) : undefined}
                        showDivider={idx > 0}
                        completing={completingId === chore.id}
                        onComplete={() => handleTapComplete(chore)}
                        onSnooze={
                          chore.scheduleType === 'recurring'
                            ? () => void handleQuickSnooze(chore)
                            : undefined
                        }
                        onEdit={() =>
                          router.push({ pathname: '/chore-form', params: { choreId: chore.id } })
                        }
                      />
                    ))}
                  </Card>
                </View>
              ) : null}
            </>
          )
        ) : activeView === 'balance' ? (
          <View>
            <SectionLabel className="mb-2 px-1">{t('chores.fairnessHeading')}</SectionLabel>
            <Card className="p-4">
              <View className="gap-4">
                {fairness.map((entry) => {
                  const isMe = entry.userId === me.id;
                  const balance = entry.balanceRelativeToAverage;
                  const signedLabel = balance > 0 ? `+${balance}` : `${balance}`;
                  const balanceColor = entry.isAway
                    ? 'text-warning'
                    : balance > 0
                      ? 'text-accent'
                      : balance < 0
                        ? 'text-warning'
                        : 'text-ink-muted';
                  const ratio = Math.min(1, Math.abs(balance) / maxAbsBalance);

                  return (
                    <View key={entry.userId} className="gap-1.5">
                      <View className="flex-row items-center justify-between">
                        <View className="flex-1 flex-row items-center gap-2.5">
                          <Avatar
                            name={entry.name}
                            username={entry.username}
                            color={entry.avatarColor}
                            size="sm"
                          />
                          <Text className="text-[15px] font-medium text-ink">
                            {entry.name ?? `@${entry.username}`}
                            {isMe ? ` (${t('common.you')})` : ''}
                          </Text>
                          <Text className="text-xs text-ink-muted">
                            {t('chores.pointsShort', { count: entry.earnedPoints })}
                          </Text>
                        </View>
                        {entry.isAway ? (
                          <View className="flex-row items-center gap-1">
                            <Plane size={13} color={colors.warning} strokeWidth={2} />
                            <Text className="text-sm font-semibold text-warning">
                              {t('chores.awayBadge')}
                            </Text>
                          </View>
                        ) : (
                          <Text className={`text-sm font-semibold tabular-nums ${balanceColor}`}>
                            {signedLabel}
                          </Text>
                        )}
                      </View>

                      {!entry.isAway ? (
                        <View
                          style={{ height: 6, borderRadius: 3 }}
                          className="flex-row overflow-hidden bg-surface-muted"
                        >
                          <View className="flex-1 items-end">
                            {balance < 0 ? (
                              <View
                                style={{
                                  width: `${Math.round(ratio * 100)}%`,
                                  height: 6,
                                  borderTopLeftRadius: 3,
                                  borderBottomLeftRadius: 3,
                                  backgroundColor: colors.warning,
                                }}
                              />
                            ) : null}
                          </View>
                          <View className="w-px bg-border" />
                          <View className="flex-1 items-start">
                            {balance > 0 ? (
                              <View
                                style={{
                                  width: `${Math.round(ratio * 100)}%`,
                                  height: 6,
                                  borderTopRightRadius: 3,
                                  borderBottomRightRadius: 3,
                                  backgroundColor: colors.accent,
                                }}
                              />
                            ) : null}
                          </View>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </Card>
            <Text className="mt-2 px-1 text-xs text-ink-muted">
              Smart rotation gently favors whoever has fewer recent points.
            </Text>
          </View>
        ) : recentLogs.length === 0 ? (
          <Card className="items-center py-8">
            <Text className="text-base font-semibold text-ink">{t('chores.noHistoryTitle')}</Text>
            <Text className="mt-1 text-center text-sm text-ink-muted">
              {t('chores.noHistorySubtitle')}
            </Text>
          </Card>
        ) : (
          <View className="gap-5">
            {(() => {
              const breakdownChores = [...chores]
                .filter((c) => c.tallies.length > 0)
                .sort((a, b) => b.completionCount - a.completionCount);
              if (breakdownChores.length === 0) return null;

              const legendMap = new Map<
                string,
                { userId: Id<'users'>; name: string; color: string }
              >();
              for (const c of breakdownChores) {
                for (const tally of c.tallies) {
                  if (!legendMap.has(tally.userId)) {
                    legendMap.set(tally.userId, {
                      userId: tally.userId,
                      name: tally.userId === myUserId ? t('common.you') : tally.name,
                      color: tally.avatarColor,
                    });
                  }
                }
              }
              const legendEntries = Array.from(legendMap.values());

              return (
                <View>
                  <SectionLabel className="mb-2 px-1">{t('chores.whoDoesWhat')}</SectionLabel>
                  <Card className="gap-3.5 p-4">
                    <View className="flex-row flex-wrap items-center gap-x-3.5 gap-y-1">
                      {legendEntries.map((entry) => (
                        <View key={entry.userId} className="flex-row items-center gap-1.5">
                          <View
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: 4,
                              backgroundColor: entry.color,
                            }}
                          />
                          <Text className="text-xs font-medium text-ink-muted">{entry.name}</Text>
                        </View>
                      ))}
                    </View>

                    <View className="gap-3">
                      {breakdownChores.map((chore) => (
                        <View key={chore.id} className="gap-1.5">
                          <View className="flex-row items-center justify-between gap-2">
                            <Text
                              className="min-w-0 flex-1 text-sm font-medium text-ink"
                              numberOfLines={1}
                            >
                              {chore.title}
                            </Text>
                            <View className="flex-row items-center gap-2">
                              {chore.tallies.map((tally) => (
                                <View key={tally.userId} className="flex-row items-center gap-1">
                                  <View
                                    style={{
                                      width: 6,
                                      height: 6,
                                      borderRadius: 3,
                                      backgroundColor: tally.avatarColor,
                                    }}
                                  />
                                  <Text className="text-xs font-semibold text-ink-muted tabular-nums">
                                    {tally.count}
                                  </Text>
                                </View>
                              ))}
                              <Text className="ml-0.5 text-xs font-semibold text-ink tabular-nums">
                                ({chore.completionCount}×)
                              </Text>
                            </View>
                          </View>

                          <View
                            style={{ height: 6, borderRadius: 3, gap: 2 }}
                            className="w-full flex-row overflow-hidden bg-surface-muted"
                          >
                            {chore.tallies.map((tally) => (
                              <View
                                key={tally.userId}
                                style={{
                                  flex: tally.count,
                                  height: 6,
                                  borderRadius: 3,
                                  backgroundColor: tally.avatarColor,
                                }}
                              />
                            ))}
                          </View>
                        </View>
                      ))}
                    </View>
                  </Card>
                </View>
              );
            })()}

            <View>
              <SectionLabel className="mb-2 px-1">{t('chores.recentCompletions')}</SectionLabel>
              <Card padded={false} className="overflow-hidden">
                {recentLogs.map((log, idx) => {
                  const canUndo = nowMs - log.completedAt <= 24 * 60 * 60 * 1000;
                  return (
                    <View
                      key={log.id}
                      className={`flex-row items-center justify-between px-4 py-3 ${
                        idx > 0 ? 'border-t border-border' : ''
                      }`}
                    >
                      <View className="flex-1 flex-row items-center gap-3 pr-2">
                        <Avatar
                          name={log.completedByName}
                          username={log.completedByUsername}
                          color={log.completedByAvatarColor}
                          size="sm"
                        />
                        <View className="flex-1">
                          <Text className="text-[15px] font-medium text-ink">{log.choreTitle}</Text>
                          <Text className="text-xs text-ink-muted">
                            {log.completedByName}
                            {log.loggedByName
                              ? ` (${t('chores.loggedBy', { name: log.loggedByName })})`
                              : ''}
                            , {formatRelativeTime(log.completedAt, nowMs, locale)}
                          </Text>
                        </View>
                      </View>

                      <View className="flex-row items-center gap-3">
                        <Text className="text-sm font-semibold text-accent tabular-nums">
                          +{log.pointsAwarded}
                        </Text>
                        {canUndo ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Undo ${log.choreTitle}`}
                            onPress={() => void handleUndo(log.id)}
                            hitSlop={8}
                            className="p-1"
                          >
                            <RotateCcw size={15} color={colors.inkMuted} strokeWidth={2} />
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </Card>
            </View>
          </View>
        )}
      </ScrollView>

      {Platform.OS !== 'ios' ? (
        <AndroidMenuSheet
          visible={androidMenuOpen}
          title="Reset scores?"
          subtitle="Points and tallies will start fresh from today. Completion history stays intact."
          options={[
            {
              label: 'Reset scores',
              destructive: true,
              onPress: () => {
                void (async () => {
                  try {
                    await resetFairness({ flatId: flat.id });
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  } catch (err) {
                    Alert.alert(
                      'Error',
                      extractConvexErrorMessage(err, 'Could not reset scoreboard.'),
                    );
                  }
                })();
              },
            },
            {
              label: 'Cancel',
              onPress: () => {},
            },
          ]}
          onClose={() => setAndroidMenuOpen(false)}
        />
      ) : null}
    </ScreenShell>
  );
}

function ChoreRow({
  chore,
  nowMs,
  myUserId,
  assignee,
  showDivider,
  completing,
  onComplete,
  onSnooze,
  onEdit,
}: {
  chore: ChoreOverviewItem;
  nowMs: number;
  myUserId: Id<'users'>;
  assignee?: MemberInfo;
  showDivider: boolean;
  completing: boolean;
  onComplete: () => void;
  onSnooze?: () => void;
  onEdit: () => void;
}) {
  const colors = useThemeColors();
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const swipeableRef = useRef<SwipeableMethods>(null);
  const isAnytime = chore.scheduleType === 'anytime';
  const isOneOff = chore.scheduleType === 'one_off';

  const urgency =
    chore.scheduleType === 'recurring' && chore.nextDueAt !== undefined
      ? getChoreUrgency(chore.nextDueAt, nowMs, locale)
      : undefined;

  const urgencyColor =
    urgency?.status === 'overdue'
      ? 'text-danger'
      : urgency?.status === 'due_today'
        ? 'text-warning'
        : 'text-ink-muted';

  const isMyTurn = assignee?.userId === myUserId;

  return (
    <ReanimatedSwipeable
      ref={swipeableRef}
      overshootRight={false}
      friction={2}
      rightThreshold={48}
      renderRightActions={
        onSnooze
          ? () => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Snooze ${chore.title} by 1 day`}
                onPress={() => {
                  swipeableRef.current?.close();
                  onSnooze();
                }}
                className="w-20 items-center justify-center bg-secondary active:opacity-85"
              >
                <Clock size={18} color="#ffffff" strokeWidth={2.2} />
                <Text className="mt-0.5 text-[11px] font-semibold text-white">
                  {t('chores.snoozeLabel')}
                </Text>
              </Pressable>
            )
          : undefined
      }
    >
      <View
        className={`flex-row items-center gap-3 bg-surface px-4 py-3 ${showDivider ? 'border-t border-border' : ''}`}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isAnytime ? `Log ${chore.title}` : `Complete ${chore.title}`}
          disabled={completing}
          onPress={onComplete}
          hitSlop={8}
          className={`h-7 w-7 items-center justify-center rounded-full ${
            isAnytime
              ? 'bg-accent-soft active:opacity-75'
              : isMyTurn
                ? 'border-2 border-accent active:bg-accent-soft'
                : 'border-2 border-ink-muted/35 active:bg-surface-muted'
          }`}
        >
          {completing ? (
            <ActivityIndicator size="small" />
          ) : isAnytime ? (
            <Plus size={15} color={colors.accent} strokeWidth={2.5} />
          ) : null}
        </Pressable>

        <Pressable accessibilityRole="button" onPress={onEdit} className="min-w-0 flex-1 pr-2">
          <Text className="text-[16px] font-medium text-ink" numberOfLines={1}>
            {chore.title}
          </Text>

          <View className="mt-1 flex-row flex-wrap items-center gap-x-3 gap-y-1">
            {urgency ? (
              <Text className={`text-[13px] font-medium ${urgencyColor}`}>{urgency.label}</Text>
            ) : null}

            {chore.scheduleType === 'recurring' && chore.intervalDays ? (
              <View className="flex-row items-center gap-1">
                <Repeat size={12} color={colors.inkMuted} strokeWidth={2} />
                <Text className="text-[12px] text-ink-muted">
                  {formatIntervalDays(chore.intervalDays, locale)}
                </Text>
              </View>
            ) : null}

            {isOneOff ? (
              <Text className="text-[12px] text-ink-muted">{t('chores.oneOff')}</Text>
            ) : null}

            {isAnytime ? (
              chore.lastCompletedByName ? (
                <Text className="text-[12px] text-ink-muted" numberOfLines={1}>
                  {t('chores.lastDoneBy', { name: chore.lastCompletedByName })}
                  {chore.completionCount > 1 ? ` · ${chore.completionCount}×` : ''}
                </Text>
              ) : (
                <Text className="text-[12px] text-ink-muted">{t('chores.tapToLog')}</Text>
              )
            ) : null}
          </View>
        </Pressable>

        <View className="flex-row items-center gap-2.5">
          {assignee ? (
            <View className="relative">
              <Avatar
                name={assignee.name}
                username={assignee.username}
                color={assignee.avatarColor}
                size="sm"
              />
              {chore.assignmentMode === 'rotating' ? (
                <View className="absolute -right-1 -bottom-1 h-4 w-4 items-center justify-center rounded-full border border-surface bg-surface-muted">
                  <RefreshCw size={9} color={colors.inkMuted} strokeWidth={2.5} />
                </View>
              ) : null}
            </View>
          ) : null}

          <Text className="min-w-[30px] text-right text-sm font-semibold text-accent tabular-nums">
            +{chore.points}
          </Text>
        </View>
      </View>
    </ReanimatedSwipeable>
  );
}
