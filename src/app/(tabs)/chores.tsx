import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { ScreenShell } from '@/components/screen-shell';
import { Avatar, Badge, Button, Card, SectionLabel, SegmentedControl } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { formatIntervalDays, formatRelativeTime, getChoreUrgency } from '@/domain/chores/fairness';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';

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
    <ScreenShell title="Chores" subtitle={subtitle}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24, gap: 16 }}
      >
        {/* Fairness Balance Leaderboard */}
        <Card className="p-4">
          <View className="flex-row items-center justify-between">
            <SectionLabel>Fairness balance</SectionLabel>
            <Button
              label="+ New chore"
              size="sm"
              onPress={() => router.push('/chore-form')}
              className="px-3 py-1.5"
            />
          </View>

          <View className="mt-3 gap-3">
            {fairness.map((entry) => {
              const isMe = entry.userId === me.id;
              const balance = entry.balanceRelativeToAverage;
              const signedLabel = balance > 0 ? `+${balance} pts` : `${balance} pts`;
              const badgeTone = entry.isAway
                ? 'warning'
                : balance > 0
                  ? 'success'
                  : balance < 0
                    ? 'danger'
                    : 'neutral';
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
                      <Text className="text-sm font-semibold text-ink">
                        {entry.name ?? `@${entry.username}`}
                        {isMe ? ' (You)' : ''}
                      </Text>
                      <Text className="text-xs text-ink-muted">{entry.earnedPoints} earned</Text>
                    </View>
                    <Badge label={entry.isAway ? 'Away' : signedLabel} tone={badgeTone} />
                  </View>

                  {!entry.isAway ? (
                    <View className="h-1.5 flex-row overflow-hidden rounded-full bg-surface-muted">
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
                            className="h-full rounded-r-full bg-success"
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

        <SegmentedControl options={TAB_OPTIONS} value={activeView} onChange={setActiveView} />

        {activeView === 'tasks' ? (
          chores.length === 0 ? (
            <Card className="items-center border-dashed py-8">
              <Text className="text-base font-semibold text-ink">No chores set up yet</Text>
              <Text className="mt-1 text-center text-sm text-ink-muted">
                Add your flat&apos;s recurring cleaning tasks, or start with a quick 4-task starter
                pack.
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
                <Card className="p-4">
                  <SectionLabel className="mb-2">Due & overdue ({dueChores.length})</SectionLabel>
                  <View className="gap-1">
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
                  </View>
                </Card>
              ) : null}

              {upcomingChores.length > 0 ? (
                <Card className="p-4">
                  <SectionLabel className="mb-2">Upcoming ({upcomingChores.length})</SectionLabel>
                  <View className="gap-1">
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
                  </View>
                </Card>
              ) : null}
            </>
          )
        ) : recentLogs.length === 0 ? (
          <Card className="items-center border-dashed py-8">
            <Text className="text-base font-semibold text-ink">No completions yet</Text>
            <Text className="mt-1 text-center text-sm text-ink-muted">
              Complete a chore from the Tasks tab to start tracking points and history.
            </Text>
          </Card>
        ) : (
          <Card className="p-4">
            <SectionLabel className="mb-2">Recent completions</SectionLabel>
            <View className="gap-1">
              {recentLogs.map((log, idx) => {
                const canUndo =
                  (log.completedBy === me.id || isAdmin) &&
                  nowMs - log.completedAt <= 24 * 60 * 60 * 1000;
                return (
                  <View
                    key={log.id}
                    className={`flex-row items-center justify-between py-2.5 ${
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
                        <Text className="text-sm font-semibold text-ink">{log.choreTitle}</Text>
                        <Text className="text-xs text-ink-muted">
                          {log.completedByName} · {formatRelativeTime(log.completedAt, nowMs)}
                        </Text>
                      </View>
                    </View>

                    <View className="flex-row items-center gap-2">
                      <Badge label={`+${log.pointsAwarded}`} tone="success" />
                      {canUndo ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleUndo(log.id)}
                          hitSlop={8}
                        >
                          <Text className="text-xs font-semibold text-accent">Undo</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          </Card>
        )}
      </ScrollView>

      {/* Floating Undo Toast after completing a chore */}
      {undoBanner ? (
        <View className="absolute right-4 bottom-safe-offset-16 left-4 items-center">
          <View className="flex-row items-center gap-3 rounded-full border border-success/40 bg-surface px-4 py-2.5 shadow-sm">
            <Text className="text-xs font-semibold text-ink">
              {undoBanner.title} (+{undoBanner.points} pts)
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleUndo(undoBanner.logId)}
              hitSlop={8}
            >
              <Text className="text-xs font-bold text-accent">Undo</Text>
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
  const urgencyTone =
    urgency.status === 'overdue'
      ? 'danger'
      : urgency.status === 'due_today'
        ? 'warning'
        : 'neutral';

  return (
    <View
      className={`flex-row items-center justify-between py-2.5 ${
        showDivider ? 'border-t border-border' : ''
      }`}
    >
      <Pressable accessibilityRole="button" onPress={onEdit} className="flex-1 pr-3">
        <Text className="text-base font-semibold text-ink">{chore.title}</Text>
        <View className="mt-1.5 flex-row flex-wrap items-center gap-1.5">
          <Badge label={urgency.label} tone={urgencyTone} />
          <Badge label={`+${chore.points} pts`} tone="accent" />
          <Badge label={formatIntervalDays(chore.intervalDays)} />
          {assigneeName ? <Badge label={assigneeName} /> : null}
        </View>
      </Pressable>

      <Button
        label="Done"
        variant="success"
        size="sm"
        loading={completing}
        onPress={onComplete}
        className="px-4 py-2"
      />
    </View>
  );
}
