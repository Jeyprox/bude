import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { Stack, router } from 'expo-router';
import {
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  Home,
  MoreHorizontal,
  Package,
  Plus,
  Receipt,
  Repeat,
  ShoppingBag,
  Trash2,
  Utensils,
  Zap,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';

import { ScreenShell } from '@/components/screen-shell';
import {
  AndroidMenuSheet,
  Avatar,
  Button,
  Card,
  Chip,
  SectionLabel,
  SegmentedControl,
} from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  EXPENSE_CATEGORIES,
  formatDayOfMonth,
  formatShortDate,
  getUserExpenseImpact,
} from '@/domain/finances/splits';
import { formatCents } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

type FinancesTabView = 'expenses' | 'balances' | 'recurring';

const TAB_OPTIONS = [
  { value: 'expenses', label: 'Expenses' },
  { value: 'balances', label: 'Balances' },
  { value: 'recurring', label: 'Recurring' },
] as const;

function CategoryIcon({
  category,
  isSettlement,
  isRecurring,
  color,
}: {
  category?: string;
  isSettlement: boolean;
  isRecurring: boolean;
  color: string;
}) {
  if (isSettlement) return <ArrowRightLeft size={16} color={color} strokeWidth={2} />;
  if (category === 'groceries') return <ShoppingBag size={16} color={color} strokeWidth={2} />;
  if (category === 'rent') return <Home size={16} color={color} strokeWidth={2} />;
  if (category === 'utilities') return <Zap size={16} color={color} strokeWidth={2} />;
  if (category === 'household') return <Package size={16} color={color} strokeWidth={2} />;
  if (category === 'dining') return <Utensils size={16} color={color} strokeWidth={2} />;
  if (isRecurring) return <Repeat size={16} color={color} strokeWidth={2} />;
  return <Receipt size={16} color={color} strokeWidth={2} />;
}

export default function FinancesScreen() {
  const colors = useThemeColors();
  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const flatId = myFlat?.flat.id;

  const overview = useQuery(api.finances.getOverview, flatId ? { flatId } : 'skip');
  const setSimplifyDebts = useMutation(api.finances.setSimplifyDebts);
  const removeExpense = useMutation(api.finances.removeExpense);
  const toggleRecurringExpense = useMutation(api.finances.toggleRecurringExpense);
  const removeRecurringExpense = useMutation(api.finances.removeRecurringExpense);

  const [activeView, setActiveView] = useState<FinancesTabView>('expenses');
  const [monthOffset, setMonthOffset] = useState(0);
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [androidMenuOpen, setAndroidMenuOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const recentMonths = useMemo(() => {
    const base = new Date(nowMs);
    return Array.from({ length: 12 }, (_, idx) => {
      const offset = -idx;
      const d = new Date(base.getFullYear(), base.getMonth() + offset, 1);
      return {
        offset,
        label: d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
      };
    });
  }, [nowMs]);

  const selectedMonthInfo = useMemo(() => {
    const base = new Date(nowMs);
    const target = new Date(base.getFullYear(), base.getMonth() + monthOffset, 1);
    const startMs = target.getTime();
    const endMs = new Date(target.getFullYear(), target.getMonth() + 1, 1).getTime();
    const label = target.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    return { startMs, endMs, label };
  }, [monthOffset, nowMs]);

  const monthlyBreakdown = useMemo(() => {
    const list = overview?.expenses ?? [];
    const totals = new Map<string, number>();
    let totalCents = 0;

    for (const exp of list) {
      if (exp.isSettlement) continue;
      if (
        exp.expenseDate < selectedMonthInfo.startMs ||
        exp.expenseDate >= selectedMonthInfo.endMs
      ) {
        continue;
      }
      const key = exp.category ?? 'other';
      totals.set(key, (totals.get(key) ?? 0) + exp.amountCents);
      totalCents += exp.amountCents;
    }

    const labelByKey = new Map<string, string>(EXPENSE_CATEGORIES.map((c) => [c.id, c.label]));
    const rows = Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([key, cents]) => ({
        key,
        label: labelByKey.get(key) ?? 'Other',
        cents,
        pct: totalCents > 0 ? Math.round((cents / totalCents) * 100) : 0,
      }));

    return { totalCents, rows };
  }, [overview?.expenses, selectedMonthInfo.endMs, selectedMonthInfo.startMs]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  if (myFlat === undefined || overview === undefined || me === undefined) {
    return (
      <ScreenShell title="Finances">
        <View className="flex-1 items-center justify-center bg-canvas">
          <ActivityIndicator size="large" />
        </View>
      </ScreenShell>
    );
  }

  if (myFlat === null || me === null) {
    return <ScreenShell title="Finances" />;
  }

  const { flat } = myFlat;
  const myUserId = me.id;
  const {
    simplifyDebts,
    totalSpentThisMonthCents,
    balances,
    transfers,
    expenses,
    recurringExpenses,
  } = overview;

  const myBalanceCents = balances.find((entry) => entry.userId === myUserId)?.netBalanceCents ?? 0;

  const maxAbsBalance = Math.max(100, ...balances.map((entry) => Math.abs(entry.netBalanceCents)));

  async function handleToggleSimplify(next: boolean) {
    if (next === simplifyDebts) return;
    try {
      await setSimplifyDebts({ flatId: flat.id, simplifyDebts: next });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (err) {
      Alert.alert('Error', extractConvexErrorMessage(err, 'Could not update debt mode.'));
    }
  }

  function handleOpenSettle(transfer: (typeof transfers)[number]) {
    router.push({
      pathname: '/settle-up',
      params: {
        fromUserId: transfer.fromUserId,
        toUserId: transfer.toUserId,
        amountCents: String(transfer.amountCents),
      },
    });
  }

  function handleTapExpense(expense: (typeof expenses)[number]) {
    if (!expense.isSettlement) {
      router.push({
        pathname: '/expense-form',
        params: { expenseId: expense.id },
      });
      return;
    }

    const recipientName = expense.splits[0]?.name ?? 'roommate';
    const summary = `${expense.paidByName} paid ${recipientName} ${formatCents(expense.amountCents, flat.currency)}`;

    Alert.alert('Settlement', summary, [
      { text: 'Close', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await removeExpense({ expenseId: expense.id });
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            } catch (err) {
              Alert.alert('Error', extractConvexErrorMessage(err, 'Could not delete settlement.'));
            }
          })();
        },
      },
    ]);
  }

  async function handleToggleRecurring(recurringExpenseId: Id<'recurringExpenses'>, next: boolean) {
    try {
      await toggleRecurringExpense({ recurringExpenseId, active: next });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (err) {
      Alert.alert('Error', extractConvexErrorMessage(err, 'Could not update recurring bill.'));
    }
  }

  function handleDeleteRecurring(id: Id<'recurringExpenses'>, title: string) {
    Alert.alert(
      `Delete "${title}"?`,
      'Future bills will stop generating. Past expenses remain in the ledger.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await removeRecurringExpense({ recurringExpenseId: id });
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              } catch (err) {
                Alert.alert(
                  'Error',
                  extractConvexErrorMessage(err, 'Could not delete recurring bill.'),
                );
              }
            })();
          },
        },
      ],
    );
  }

  const standingLabel =
    myBalanceCents > 0 ? "You're owed" : myBalanceCents < 0 ? 'You owe' : 'All settled up';
  const standingAmount =
    myBalanceCents > 0
      ? `+${formatCents(myBalanceCents, flat.currency)}`
      : myBalanceCents < 0
        ? `-${formatCents(-myBalanceCents, flat.currency)}`
        : formatCents(0, flat.currency);
  const standingColor =
    myBalanceCents > 0 ? 'text-accent' : myBalanceCents < 0 ? 'text-danger' : 'text-ink';

  return (
    <ScreenShell
      title="Finances"
      rightAction={
        Platform.OS !== 'ios' ? (
          <View className="flex-row items-center gap-3 pr-1">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Finance options"
              onPress={() => setAndroidMenuOpen(true)}
              hitSlop={8}
              className="p-1 active:opacity-60"
            >
              <MoreHorizontal size={20} color={colors.ink} strokeWidth={2} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add expense"
              onPress={() =>
                router.push(
                  activeView === 'recurring' ? '/recurring-expense-form' : '/expense-form',
                )
              }
              hitSlop={8}
              className="flex-row items-center gap-1 p-1 active:opacity-60"
            >
              <Plus size={20} color={colors.accent} strokeWidth={2.25} />
              <Text className="text-[15px] font-semibold text-accent">Add</Text>
            </Pressable>
          </View>
        ) : undefined
      }
    >
      {Platform.OS === 'ios' ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="plus"
            accessibilityLabel="Add expense"
            onPress={() =>
              router.push(activeView === 'recurring' ? '/recurring-expense-form' : '/expense-form')
            }
          >
            Add
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Menu
            icon="ellipsis"
            title="Settlements"
            accessibilityLabel="Finance options"
          >
            <Stack.Toolbar.Label>More</Stack.Toolbar.Label>
            <Stack.Toolbar.MenuAction
              icon="arrow.triangle.branch"
              isOn={simplifyDebts}
              onPress={() => void handleToggleSimplify(true)}
            >
              Simplified debts
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              icon="arrow.left.arrow.right"
              isOn={!simplifyDebts}
              onPress={() => void handleToggleSimplify(false)}
            >
              Direct balances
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
        {/* Hero Standing + Transfers */}
        <Card className="p-5">
          <Text className="text-[13px] font-medium text-ink-muted">{standingLabel}</Text>
          <Text
            className={`mt-1 text-[34px] font-bold tracking-tight tabular-nums ${standingColor}`}
          >
            {standingAmount}
          </Text>
          {totalSpentThisMonthCents > 0 ? (
            <Text className="mt-1 text-xs text-ink-muted">
              {formatCents(totalSpentThisMonthCents, flat.currency)} spent by the flat this month
            </Text>
          ) : null}

          {transfers.length > 0 ? (
            <View className="mt-4 border-t border-border pt-3.5">
              <Text className="mb-2.5 text-xs font-medium text-ink-muted">
                {simplifyDebts ? 'Simplified settlements' : 'Direct balances'}
              </Text>
              <View className="gap-3">
                {transfers.map((transfer) => {
                  const key = `${transfer.fromUserId}-${transfer.toUserId}`;
                  const involvesMe =
                    transfer.fromUserId === myUserId || transfer.toUserId === myUserId;
                  const fromLabel = transfer.fromUserId === myUserId ? 'You' : transfer.fromName;
                  const toLabel = transfer.toUserId === myUserId ? 'you' : transfer.toName;

                  return (
                    <View key={key} className="flex-row items-center justify-between gap-2">
                      <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                        <Avatar
                          name={transfer.fromName}
                          username={transfer.fromUsername}
                          color={transfer.fromAvatarColor}
                          size="sm"
                        />
                        <View className="min-w-0 flex-1">
                          <Text className="text-[14px] font-medium text-ink" numberOfLines={1}>
                            {fromLabel} {transfer.fromUserId === myUserId ? 'owe' : 'owes'}{' '}
                            {toLabel}
                          </Text>
                          <Text className="text-xs font-semibold text-ink-muted tabular-nums">
                            {formatCents(transfer.amountCents, flat.currency)}
                          </Text>
                        </View>
                      </View>

                      <Button
                        label="Settle"
                        variant={involvesMe ? 'primary' : 'secondary'}
                        size="sm"
                        onPress={() => handleOpenSettle(transfer)}
                        className="px-3.5 py-1.5"
                      />
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}
        </Card>

        <SegmentedControl options={TAB_OPTIONS} value={activeView} onChange={setActiveView} />

        {activeView === 'expenses' ? (
          expenses.length === 0 ? (
            <Card className="items-center py-9">
              <View className="mb-3 h-11 w-11 items-center justify-center rounded-full bg-surface-muted">
                <Receipt size={20} color={colors.inkMuted} strokeWidth={1.75} />
              </View>
              <Text className="text-base font-semibold text-ink">No expenses yet</Text>
              <Text className="mt-1 text-center text-sm text-ink-muted">
                Log shared groceries, utilities, or check out straight from the Shopping list.
              </Text>
              <Button
                label="Add first expense"
                size="sm"
                onPress={() => router.push('/expense-form')}
                className="mt-4 px-5"
              />
            </Card>
          ) : (
            <View className="gap-5">
              <View>
                <View className="mb-2 flex-row items-center justify-between px-1">
                  <SectionLabel>Spending breakdown</SectionLabel>
                  <View className="flex-row items-center gap-1.5">
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Previous month"
                      onPress={() => setMonthOffset((prev) => prev - 1)}
                      hitSlop={8}
                      className="rounded-full p-1 active:bg-surface-muted"
                    >
                      <ChevronLeft size={16} color={colors.inkMuted} strokeWidth={2.2} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Choose month"
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setShowMonthPicker((prev) => !prev);
                      }}
                      hitSlop={6}
                      className="rounded-full bg-surface px-2.5 py-1 active:opacity-70"
                    >
                      <Text className="text-center text-xs font-semibold text-ink">
                        {selectedMonthInfo.label}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Next month"
                      disabled={monthOffset >= 0}
                      onPress={() => setMonthOffset((prev) => Math.min(0, prev + 1))}
                      hitSlop={8}
                      className={`rounded-full p-1 active:bg-surface-muted ${
                        monthOffset >= 0 ? 'opacity-30' : ''
                      }`}
                    >
                      <ChevronRight size={16} color={colors.inkMuted} strokeWidth={2.2} />
                    </Pressable>
                  </View>
                </View>

                {showMonthPicker ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    className="-mx-5 mb-2.5"
                    contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
                  >
                    {recentMonths.map((entry) => (
                      <Chip
                        key={entry.offset}
                        label={entry.label}
                        selected={monthOffset === entry.offset}
                        onPress={() => {
                          void Haptics.selectionAsync();
                          setMonthOffset(entry.offset);
                          setShowMonthPicker(false);
                        }}
                      />
                    ))}
                  </ScrollView>
                ) : null}

                <Card>
                  {monthlyBreakdown.totalCents === 0 ? (
                    <Text className="py-1 text-center text-sm text-ink-muted">
                      No expenses logged in {selectedMonthInfo.label}.
                    </Text>
                  ) : (
                    <View className="gap-3">
                      <View className="flex-row items-baseline justify-between">
                        <Text className="text-xs font-medium text-ink-muted">Total spent</Text>
                        <Text className="text-lg font-bold text-ink tabular-nums">
                          {formatCents(monthlyBreakdown.totalCents, flat.currency)}
                        </Text>
                      </View>
                      {monthlyBreakdown.rows.map((row, idx) => (
                        <View key={row.key} className="gap-1">
                          <View className="flex-row items-center justify-between">
                            <View className="flex-row items-center gap-2">
                              <CategoryIcon
                                category={row.key}
                                isSettlement={false}
                                isRecurring={false}
                                color={idx === 0 ? colors.accent : colors.inkMuted}
                              />
                              <Text className="text-sm font-medium text-ink">{row.label}</Text>
                            </View>
                            <Text className="text-xs font-semibold text-ink-muted tabular-nums">
                              {formatCents(row.cents, flat.currency)} ({row.pct}%)
                            </Text>
                          </View>
                          <View
                            style={{ height: 6, borderRadius: 3 }}
                            className="w-full overflow-hidden bg-surface-muted"
                          >
                            <View
                              style={{
                                height: 6,
                                borderRadius: 3,
                                width: `${Math.max(4, row.pct)}%`,
                                backgroundColor:
                                  idx === 0
                                    ? colors.accent
                                    : idx === 1
                                      ? colors.secondary
                                      : colors.inkMuted,
                              }}
                            />
                          </View>
                        </View>
                      ))}
                    </View>
                  )}
                </Card>
              </View>

              <View>
                <SectionLabel className="mb-2 px-1">Recent activity</SectionLabel>
                <Card padded={false} className="px-4 py-1">
                  {expenses.map((expense, idx) => {
                    const recipientName = expense.splits[0]?.name ?? 'roommate';
                    const impact = getUserExpenseImpact(expense, myUserId);
                    const accentIcon = expense.isSettlement || Boolean(expense.recurringExpenseId);

                    return (
                      <Pressable
                        key={expense.id}
                        accessibilityRole="button"
                        onPress={() => handleTapExpense(expense)}
                        className={`flex-row items-center gap-3 py-3 active:opacity-70 ${
                          idx > 0 ? 'border-t border-border' : ''
                        }`}
                      >
                        <View
                          className={`h-9 w-9 items-center justify-center rounded-full ${
                            accentIcon ? 'bg-accent-soft' : 'bg-surface-muted'
                          }`}
                        >
                          <CategoryIcon
                            category={expense.category}
                            isSettlement={expense.isSettlement}
                            isRecurring={Boolean(expense.recurringExpenseId)}
                            color={accentIcon ? colors.accent : colors.inkMuted}
                          />
                        </View>

                        <View className="min-w-0 flex-1 pr-2">
                          <Text className="text-[15px] font-medium text-ink" numberOfLines={1}>
                            {expense.isSettlement
                              ? `${expense.paidByName} paid ${recipientName}`
                              : expense.title}
                          </Text>
                          <Text className="mt-0.5 text-xs text-ink-muted" numberOfLines={1}>
                            {expense.isSettlement
                              ? `Settlement, ${formatShortDate(expense.expenseDate, nowMs)}`
                              : `Paid by ${expense.paidBy === myUserId ? 'you' : expense.paidByName}, ${formatShortDate(expense.expenseDate, nowMs)}`}
                          </Text>
                        </View>

                        <View className="items-end">
                          <Text
                            className={`text-[15px] font-semibold tabular-nums ${
                              expense.isSettlement ? 'text-accent' : 'text-ink'
                            }`}
                          >
                            {formatCents(expense.amountCents, flat.currency)}
                          </Text>
                          {!expense.isSettlement ? (
                            <Text
                              className={`mt-0.5 text-[11px] font-medium tabular-nums ${
                                impact.kind === 'lent'
                                  ? 'text-accent'
                                  : impact.kind === 'owe'
                                    ? 'text-danger'
                                    : 'text-ink-muted'
                              }`}
                            >
                              {impact.kind === 'lent'
                                ? `You lent ${formatCents(impact.amountCents, flat.currency)}`
                                : impact.kind === 'owe'
                                  ? `You owe ${formatCents(impact.amountCents, flat.currency)}`
                                  : impact.kind === 'uninvolved'
                                    ? 'Not involved'
                                    : 'Just you'}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </Card>
              </View>
            </View>
          )
        ) : activeView === 'balances' ? (
          <View className="gap-4">
            <View>
              <SectionLabel className="mb-2 px-1">Roommate balances</SectionLabel>

              <Card className="p-4">
                <View className="gap-3.5">
                  {balances.map((entry) => {
                    const isMe = entry.userId === myUserId;
                    const net = entry.netBalanceCents;
                    const signed =
                      net > 0
                        ? `+${formatCents(net, flat.currency)}`
                        : net < 0
                          ? `-${formatCents(-net, flat.currency)}`
                          : formatCents(0, flat.currency);
                    const balanceColor =
                      net > 0 ? 'text-accent' : net < 0 ? 'text-danger' : 'text-ink-muted';
                    const ratio = Math.min(1, Math.abs(net) / maxAbsBalance);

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
                          </View>
                          <Text className={`text-sm font-semibold tabular-nums ${balanceColor}`}>
                            {signed}
                          </Text>
                        </View>

                        <View className="h-1 flex-row overflow-hidden rounded-full bg-surface-muted">
                          <View className="flex-1 items-end">
                            {net < 0 ? (
                              <View
                                style={{ width: `${Math.round(ratio * 100)}%` }}
                                className="h-full rounded-l-full bg-danger"
                              />
                            ) : null}
                          </View>
                          <View className="w-px bg-border" />
                          <View className="flex-1 items-start">
                            {net > 0 ? (
                              <View
                                style={{ width: `${Math.round(ratio * 100)}%` }}
                                className="h-full rounded-r-full bg-accent"
                              />
                            ) : null}
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </Card>
            </View>

            {myFlat.members.length > 1 ? (
              <Button
                label="Record a payment"
                variant="secondary"
                icon={<ArrowRightLeft size={16} color={colors.ink} strokeWidth={2} />}
                onPress={() => router.push('/settle-up')}
              />
            ) : null}
          </View>
        ) : (
          <View className="gap-4">
            {recurringExpenses.length === 0 ? (
              <Card className="items-center py-9">
                <View className="mb-3 h-11 w-11 items-center justify-center rounded-full bg-surface-muted">
                  <Repeat size={20} color={colors.inkMuted} strokeWidth={1.75} />
                </View>
                <Text className="text-base font-semibold text-ink">No recurring bills yet</Text>
                <Text className="mt-1 text-center text-sm text-ink-muted">
                  Automate monthly rent, WiFi, or electricity — even weighted by room size.
                </Text>
                <Button
                  label="Add recurring bill"
                  size="sm"
                  onPress={() => router.push('/recurring-expense-form')}
                  className="mt-4 px-5"
                />
              </Card>
            ) : (
              <>
                <View>
                  <SectionLabel className="mb-2 px-1">Monthly bills</SectionLabel>
                  <Card padded={false} className="px-4 py-1">
                    {recurringExpenses.map((bill, idx) => (
                      <View
                        key={bill.id}
                        className={`flex-row items-center justify-between gap-3 py-3 ${
                          idx > 0 ? 'border-t border-border' : ''
                        }`}
                      >
                        <View className="min-w-0 flex-1">
                          <Text
                            className={`text-[15px] font-medium ${
                              bill.active ? 'text-ink' : 'text-ink-muted'
                            }`}
                          >
                            {bill.title}
                          </Text>
                          <Text className="mt-0.5 text-xs text-ink-muted">
                            {formatDayOfMonth(bill.dayOfMonth)} of month, paid by {bill.paidByName},{' '}
                            {bill.participantCount}{' '}
                            {bill.participantCount === 1 ? 'person' : 'people'}
                          </Text>
                        </View>

                        <View className="flex-row items-center gap-2.5">
                          <Text className="text-sm font-semibold text-ink tabular-nums">
                            {formatCents(bill.amountCents, flat.currency)}
                          </Text>
                          <Switch
                            value={bill.active}
                            trackColor={{ false: colors.surfaceMuted, true: colors.accent }}
                            thumbColor="#ffffff"
                            onValueChange={(next) => void handleToggleRecurring(bill.id, next)}
                          />
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Delete ${bill.title}`}
                            onPress={() => handleDeleteRecurring(bill.id, bill.title)}
                            hitSlop={8}
                            className="p-1"
                          >
                            <Trash2 size={16} color={colors.inkMuted} strokeWidth={2} />
                          </Pressable>
                        </View>
                      </View>
                    ))}
                  </Card>
                </View>

                <Button
                  label="Add recurring bill"
                  variant="secondary"
                  icon={<Repeat size={16} color={colors.ink} strokeWidth={2} />}
                  onPress={() => router.push('/recurring-expense-form')}
                />
              </>
            )}
          </View>
        )}
      </ScrollView>

      {Platform.OS !== 'ios' ? (
        <AndroidMenuSheet
          visible={androidMenuOpen}
          title="Settlements"
          options={[
            {
              label: 'Simplified debts',
              selected: simplifyDebts,
              onPress: () => void handleToggleSimplify(true),
            },
            {
              label: 'Direct balances',
              selected: !simplifyDebts,
              onPress: () => void handleToggleSimplify(false),
            },
          ]}
          onClose={() => setAndroidMenuOpen(false)}
        />
      ) : null}
    </ScreenShell>
  );
}
