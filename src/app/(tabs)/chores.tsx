import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { CheckCheck, Plane, Plus, RotateCcw } from 'lucide-react-native';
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

const TAB_OPTIONS = [
  { value: 'tasks', label: 'Tasks' },
  { value: 'history', label: 'History' },
] as const;

const STARTER_CHORES = [
  { title: 'Take out trash', points: 5, intervalDays: 3 },
  { title: 'Clean kitchen', points: 15, intervalDays: 7 },
  { title: 'Vacuum common areas', points: 20, intervalDays: 7 },
  { title: 'Clean bathroom', points: 25, intervalDays: 7 },
] as const;

export default function ChoresScreen() {
  const colors = useThemeColors();
  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const flatId = myFlat?.flat.id;

  const overview = useQuery(api.chores.getOverview, flatId ? { flatId } : 'skip');
  const completeChore = useMutation(api.chores.completeChore);
  const undoChoreLog = useMutation(api.chores.undoChoreLog);
  const createChore = useMutation(api.chores.createChore);

  const [activeView, setActiveView] = useState<ChoresTabView>('tasks');
  const [completingId, setCompletingId] = useState<Id<'chores'> | null>(null);
  const [seedingStarter, setSeedingStarter] = useState(false);
  const [undoBanner, setUndoBanner] = useState<{
    logId: Id<'choreLogs'>;
    title: string;
    points: number;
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

  const memberNameById = useMemo(() => {
    const map = new Map<Id<'users'>, string>();
    for (const member of myFlat?.members ?? []) {
      map.set(member.userId, member.name ?? `@${member.username}`);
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
  const { chores, fairness, recentLogs } = overview;
  const isAdmin = myMembership.role === 'admin';

  const dueChores = chores.filter((c) => {
    const status = getChoreUrgency(c.nextDueAt, nowMs).status;
    return status === 'overdue' || status === 'due_today';
  });
  const upcomingChores = chores.filter(
    (c) => getChoreUrgency(c.nextDueAt, nowMs).status === 'upcoming',
  );

  const maxAbsBalance = Math.max(
    10,
    ...fairness.filter((f) => !f.isAway).map((f) => Math.abs(f.balanceRelativeToAverage)),
  );

  async function handleComplete(choreId: Id<'chores'>, title: string) {
    setCompletingId(choreId);
    try {
      const result = await completeChore({ choreId });
      setNowMs(Date.now());
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setUndoBanner({ logId: result.logId, title, points: result.pointsAwarded });
    } catch (err) {
      Alert.alert('Error', extractConvexErrorMessage(err, 'Could not complete chore.'));
    } finally {
      setCompletingId(null);
    }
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
          intervalDays: preset.intervalDays,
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

  const subtitle =
    dueChores.length === 0
      ? 'All caught up'
      : `${dueChores.length} ${dueChores.length === 1 ? 'chore' : 'chores'} due`;

  return (
    <ScreenShell
      title="Chores"
      subtitle={subtitle}
      rightAction={
        <Button
          label="New"
          icon={<Plus size={16} color="#ffffff" strokeWidth={2.25} />}
          size="sm"
          onPress={() => router.push('/chore-form')}
          className="px-3.5 py-2"
        />
      }
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24, gap: 20 }}
      >
        {/* Fairness Balance */}
        <View>
          <SectionLabel className="mb-2 px-1">Fairness balance</SectionLabel>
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
                Add your flat&apos;s recurring tasks, or start with a 4-task starter pack.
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
                        assigneeName={
                          chore.assignedTo ? memberNameById.get(chore.assignedTo) : undefined
                        }
                        showDivider={idx > 0}
                        completing={completingId === chore.id}
                        onComplete={() => void handleComplete(chore.id, chore.title)}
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
                        assigneeName={
                          chore.assignedTo ? memberNameById.get(chore.assignedTo) : undefined
                        }
                        showDivider={idx > 0}
                        completing={completingId === chore.id}
                        onComplete={() => void handleComplete(chore.id, chore.title)}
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
                  (log.completedBy === me.id || isAdmin) &&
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
                          {log.completedByName}, {formatRelativeTime(log.completedAt, nowMs)}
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

      {/* Floating Undo Toast after completing a chore */}
      {undoBanner ? (
        <View className="absolute right-4 bottom-safe-offset-16 left-4 items-center">
          <View className="flex-row items-center gap-4 rounded-full bg-ink px-4 py-2.5 shadow-sm">
            <Text className="text-xs font-medium text-canvas">
              {undoBanner.title} (+{undoBanner.points} pts)
            </Text>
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
  assigneeName,
  showDivider,
  completing,
  onComplete,
  onEdit,
}: {
  chore: {
    id: Id<'chores'>;
    title: string;
    points: number;
    intervalDays: number;
    nextDueAt: number;
  };
  nowMs: number;
  assigneeName?: string;
  showDivider: boolean;
  completing: boolean;
  onComplete: () => void;
  onEdit: () => void;
}) {
  const urgency = getChoreUrgency(chore.nextDueAt, nowMs);
  const urgencyColor =
    urgency.status === 'overdue'
      ? 'text-danger'
      : urgency.status === 'due_today'
        ? 'text-warning'
        : 'text-ink-muted';

  const metaParts = [formatIntervalDays(chore.intervalDays)];
  if (assigneeName) {
    metaParts.push(assigneeName);
  }

  return (
    <View
      className={`flex-row items-center gap-3 py-3 ${showDivider ? 'border-t border-border' : ''}`}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Complete ${chore.title}`}
        disabled={completing}
        onPress={onComplete}
        hitSlop={8}
        className="h-6 w-6 items-center justify-center rounded-full border-2 border-accent/60 active:bg-accent-soft"
      >
        {completing ? <ActivityIndicator size="small" /> : null}
      </Pressable>

      <Pressable accessibilityRole="button" onPress={onEdit} className="min-w-0 flex-1 pr-2">
        <Text className="text-[16px] font-medium text-ink">{chore.title}</Text>
        <Text className="mt-0.5 text-[13px] text-ink-muted">
          <Text className={`font-medium ${urgencyColor}`}>{urgency.label}</Text>
          {`, ${metaParts.join(', ')}`}
        </Text>
      </Pressable>

      <Text className="text-sm font-semibold text-accent tabular-nums">+{chore.points}</Text>
    </View>
  );
}
