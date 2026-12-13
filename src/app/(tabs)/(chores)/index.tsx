import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { CheckCheck, Plane, Plus, RefreshCw, Repeat, RotateCcw } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { ScreenShell } from '@/components/screen-shell';
import { Avatar, Button, Card, SectionLabel, SegmentedControl } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { formatIntervalDays, formatRelativeTime, getChoreUrgency } from '@/domain/chores/fairness';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

type ChoresTabView = 'tasks' | 'history';
type FairnessWindow = '30d' | 'all';

const TAB_OPTIONS = [
  { value: 'tasks', label: 'Tasks' },
  { value: 'history', label: 'History' },
] as const;

const STARTER_CHORES = [
  {
    title: 'Take out trash',
    points: 5,
    scheduleType: 'anytime' as const,
    assignmentMode: 'open' as const,
  },
  {
    title: 'Empty dishwasher',
    points: 5,
    scheduleType: 'anytime' as const,
    assignmentMode: 'open' as const,
  },
  {
    title: 'Clean kitchen',
    points: 15,
    scheduleType: 'recurring' as const,
    intervalDays: 7,
    assignmentMode: 'rotating' as const,
  },
  {
    title: 'Clean bathroom',
    points: 25,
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
  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const flatId = myFlat?.flat.id;

  const [fairnessWindow, setFairnessWindow] = useState<FairnessWindow>('30d');
  const overview = useQuery(
    api.chores.getOverview,
    flatId ? { flatId, window: fairnessWindow } : 'skip',
  );
  const completeChore = useMutation(api.chores.completeChore);
  const undoChoreLog = useMutation(api.chores.undoChoreLog);
  const createChore = useMutation(api.chores.createChore);
  const resetFairness = useMutation(api.chores.resetFairness);

  const [activeView, setActiveView] = useState<ChoresTabView>('tasks');
  const [completingId, setCompletingId] = useState<Id<'chores'> | null>(null);
  const [seedingStarter, setSeedingStarter] = useState(false);
  const [undoBanner, setUndoBanner] = useState<{
    logId: Id<'choreLogs'>;
    label: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!undoBanner) {
      return;
    }
    const timer = setTimeout(() => setUndoBanner(null), 6000);
    return () => clearTimeout(timer);
  }, [undoBanner]);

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
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" />
        </View>
      </ScreenShell>
    );
  }

  if (myFlat === null || me === null) {
    return <ScreenShell title="Chores" subtitle="No active flat." />;
  }

  const { flat, myMembership } = myFlat;
  const myUserId = me.id;
  const { chores, fairness, recentLogs } = overview;
  const isAdmin = myMembership.role === 'admin';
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
    10,
    ...fairness.filter((f) => !f.isAway).map((f) => Math.abs(f.balanceRelativeToAverage)),
  );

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
          ? `${chore.title} (+${result.pointsAwarded} to ${creditedName})`
          : `${chore.title} (+${result.pointsAwarded} pts)`;
      setUndoBanner({ logId: result.logId, label });
    } catch (err) {
      Alert.alert('Error', extractConvexErrorMessage(err, 'Could not complete chore.'));
    } finally {
      setCompletingId(null);
    }
  }

  function handleTapComplete(chore: ChoreOverviewItem) {
    if (chore.assignedTo !== undefined && chore.assignedTo !== myUserId) {
      const assigneeId = chore.assignedTo;
      const assignee = memberById.get(assigneeId);
      const assigneeName = assignee ? (assignee.name ?? `@${assignee.username}`) : 'Roommate';
      Alert.alert(
        `Complete "${chore.title}"?`,
        `Assigned to ${assigneeName}. Who should get the points?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: `${assigneeName} did it`,
            onPress: () => void submitCompletion(chore, assigneeId, assigneeName),
          },
          {
            text: 'I did it',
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
      setUndoBanner((prev) => (prev?.logId === logId ? null : prev));
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (err) {
      Alert.alert('Error', extractConvexErrorMessage(err, 'Could not undo completion.'));
    }
  }

  async function handleAddStarterChores() {
    setSeedingStarter(true);
    try {
      for (const preset of STARTER_CHORES) {
        await createChore({
          flatId: flat.id,
          title: preset.title,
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
    Alert.alert(
      'Reset fairness scoreboard?',
      'Points and tallies will start fresh from today. Completion history stays intact.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await resetFairness({ flatId: flat.id });
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              } catch (err) {
                Alert.alert('Error', extractConvexErrorMessage(err, 'Could not reset scoreboard.'));
              }
            })();
          },
        },
      ],
    );
  }

  return (
    <ScreenShell
      title="Chores"
      rightAction={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New chore"
          onPress={() => router.push('/chore-form')}
          hitSlop={10}
          className="flex-row items-center gap-1 px-1 py-1 active:opacity-60"
        >
          <Plus size={20} color={colors.accent} strokeWidth={2.25} />
          <Text className="text-[15px] font-semibold text-accent">New</Text>
        </Pressable>
      }
    >
      <ScrollView
        className="flex-1 bg-canvas"
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 20 }}
      >
        {/* Fairness Balance */}
        <View>
          <View className="mb-2 flex-row items-center justify-between px-1">
            <SectionLabel>Fairness balance</SectionLabel>
            <View className="flex-row items-center gap-3">
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: fairnessWindow === '30d' }}
                onPress={() => setFairnessWindow('30d')}
                hitSlop={6}
              >
                <Text
                  className={`text-xs ${
                    fairnessWindow === '30d' ? 'font-semibold text-ink' : 'text-ink-muted'
                  }`}
                >
                  30 days
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: fairnessWindow === 'all' }}
                onPress={() => setFairnessWindow('all')}
                hitSlop={6}
              >
                <Text
                  className={`text-xs ${
                    fairnessWindow === 'all' ? 'font-semibold text-ink' : 'text-ink-muted'
                  }`}
                >
                  All time
                </Text>
              </Pressable>
              {isAdmin && hasAnyPoints ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Reset fairness scoreboard"
                  onPress={handleResetFairness}
                  hitSlop={8}
                >
                  <RotateCcw size={13} color={colors.inkMuted} strokeWidth={2} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <Card className="p-4">
            <View className="gap-3.5">
              {fairness.map((entry) => {
                const isMe = entry.userId === me.id;
                const balance = entry.balanceRelativeToAverage;
                const signedLabel = balance > 0 ? `+${balance}` : `${balance}`;
                const balanceColor = entry.isAway
                  ? 'text-warning'
                  : balance > 0
                    ? 'text-accent'
                    : balance < 0
                      ? 'text-danger'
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
                          {isMe ? ' (You)' : ''}
                        </Text>
                        <Text className="text-xs text-ink-muted">{entry.earnedPoints} pts</Text>
                      </View>
                      {entry.isAway ? (
                        <View className="flex-row items-center gap-1">
                          <Plane size={13} color={colors.warning} strokeWidth={2} />
                          <Text className="text-sm font-semibold text-warning">Away</Text>
                        </View>
                      ) : (
                        <Text className={`text-sm font-semibold tabular-nums ${balanceColor}`}>
                          {signedLabel}
                        </Text>
                      )}
                    </View>

                    {!entry.isAway ? (
                      <View className="h-1 flex-row overflow-hidden rounded-full bg-surface-muted">
                        <View className="flex-1 items-end">
                          {balance < 0 ? (
                            <View
                              style={{ width: `${Math.round(ratio * 100)}%` }}
                              className="h-full rounded-l-full bg-danger"
                            />
                          ) : null}
                        </View>
                        <View className="w-px bg-border" />
                        <View className="flex-1 items-start">
                          {balance > 0 ? (
                            <View
                              style={{ width: `${Math.round(ratio * 100)}%` }}
                              className="h-full rounded-r-full bg-accent"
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
        </View>

        <SegmentedControl options={TAB_OPTIONS} value={activeView} onChange={setActiveView} />

        {activeView === 'tasks' ? (
          chores.length === 0 ? (
            <Card className="items-center py-8">
              <View className="mb-3 h-11 w-11 items-center justify-center rounded-full bg-surface-muted">
                <CheckCheck size={20} color={colors.inkMuted} strokeWidth={1.75} />
              </View>
              <Text className="text-base font-semibold text-ink">No chores yet</Text>
              <Text className="mt-1 text-center text-sm text-ink-muted">
                Mix recurring cleaning schedules with anytime tally chores like the dishwasher.
              </Text>
              <View className="mt-4 w-full flex-row gap-2.5">
                <Button
                  label="Add starter pack"
                  variant="secondary"
                  size="sm"
                  loading={seedingStarter}
                  onPress={() => void handleAddStarterChores()}
                  className="flex-1"
                />
                <Button
                  label="Create custom"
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
                  <SectionLabel className="mb-2 px-1">Due now ({dueChores.length})</SectionLabel>
                  <Card padded={false} className="px-4 py-1">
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
                    Anytime ({anytimeChores.length})
                  </SectionLabel>
                  <Card padded={false} className="px-4 py-1">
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
                    Upcoming ({upcomingChores.length})
                  </SectionLabel>
                  <Card padded={false} className="px-4 py-1">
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
        ) : recentLogs.length === 0 ? (
          <Card className="items-center py-8">
            <Text className="text-base font-semibold text-ink">No completions yet</Text>
            <Text className="mt-1 text-center text-sm text-ink-muted">
              Check off a chore in Tasks to start building your flat&apos;s history.
            </Text>
          </Card>
        ) : (
          <View>
            <SectionLabel className="mb-2 px-1">Recent completions</SectionLabel>
            <Card padded={false} className="px-4 py-1">
              {recentLogs.map((log, idx) => {
                const canUndo =
                  (log.completedBy === me.id || log.loggedBy === me.id || isAdmin) &&
                  nowMs - log.completedAt <= 24 * 60 * 60 * 1000;
                return (
                  <View
                    key={log.id}
                    className={`flex-row items-center justify-between py-3 ${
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
                          {log.loggedByName ? ` (logged by ${log.loggedByName})` : ''},{' '}
                          {formatRelativeTime(log.completedAt, nowMs)}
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
        )}
      </ScrollView>

      {/* Floating Undo Toast */}
      {undoBanner ? (
        <View className="absolute right-4 bottom-safe-offset-16 left-4 items-center">
          <View className="flex-row items-center gap-4 rounded-full bg-ink px-4 py-2.5 shadow-sm">
            <Text className="text-xs font-medium text-canvas">{undoBanner.label}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleUndo(undoBanner.logId)}
              hitSlop={8}
            >
              <Text className="text-xs font-bold text-accent-soft">Undo</Text>
            </Pressable>
          </View>
        </View>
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
  onEdit,
}: {
  chore: ChoreOverviewItem;
  nowMs: number;
  myUserId: Id<'users'>;
  assignee?: MemberInfo;
  showDivider: boolean;
  completing: boolean;
  onComplete: () => void;
  onEdit: () => void;
}) {
  const colors = useThemeColors();
  const isAnytime = chore.scheduleType === 'anytime';
  const isOneOff = chore.scheduleType === 'one_off';

  const urgency =
    chore.scheduleType === 'recurring' && chore.nextDueAt !== undefined
      ? getChoreUrgency(chore.nextDueAt, nowMs)
      : undefined;

  const urgencyColor =
    urgency?.status === 'overdue'
      ? 'text-danger'
      : urgency?.status === 'due_today'
        ? 'text-warning'
        : 'text-ink-muted';

  const isMyTurn = assignee?.userId === myUserId;

  return (
    <View
      className={`flex-row items-center gap-3 py-3 ${showDivider ? 'border-t border-border' : ''}`}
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
                {formatIntervalDays(chore.intervalDays)}
              </Text>
            </View>
          ) : null}

          {isOneOff ? <Text className="text-[12px] text-ink-muted">One-off</Text> : null}

          {chore.tallies.length > 0 ? (
            <View className="flex-row items-center gap-2">
              {chore.tallies.slice(0, 3).map((tally) => (
                <View key={tally.userId} className="flex-row items-center gap-1">
                  <Avatar
                    name={tally.name}
                    username={tally.username}
                    color={tally.avatarColor}
                    size="xs"
                  />
                  <Text className="text-[12px] font-medium text-ink-muted tabular-nums">
                    {tally.count}
                  </Text>
                </View>
              ))}
            </View>
          ) : isAnytime ? (
            <Text className="text-[12px] text-ink-muted">Tap + whenever done</Text>
          ) : null}
        </View>
      </Pressable>

      <View className="flex-row items-center gap-2.5">
        {assignee ? (
          <View
            className={
              isMyTurn ? 'relative rounded-full border-[1.5px] border-accent p-[2px]' : 'relative'
            }
          >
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
  );
}
