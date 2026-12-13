import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { Stack, router } from 'expo-router';
import {
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Home,
  MoreHorizontal,
  Package,
  Pause,
  Play,
  Plus,
  Receipt,
  Repeat,
  ShoppingBag,
  Trash2,
  Utensils,
  Zap,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import { ScreenShell } from '@/components/screen-shell';
import {
  AndroidMenuSheet,
  Avatar,
  Button,
  Card,
  Chip,
  SectionLabel,
  SegmentedControl,
  TabScreenSkeleton,
  useToast,
} from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  EXPENSE_CATEGORIES,
  formatDayOfMonth,
  formatExpensesCsv,
  formatShortDate,
  getUserExpenseImpact,
} from '@/domain/finances/splits';
import { formatCents } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useCachedQueryData } from '@/lib/query-cache';
import { useThemeColors } from '@/lib/theme';

type FinancesTabView = 'expenses' | 'balances' | 'recurring';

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
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const tabOptions = [
    { value: 'expenses', label: t('finances.tabs.expenses') },
    { value: 'balances', label: t('finances.tabs.balances') },
    { value: 'recurring', label: t('finances.tabs.recurring') },
  ] as const;
  const { showToast } = useToast();
  const liveFlat = useQuery(api.flats.getMyFlat);
  const liveMe = useQuery(api.users.me);
  const myFlat = useCachedQueryData('flats:myFlat', liveFlat);
  const me = useCachedQueryData('users:me', liveMe);
  const flatId = myFlat?.flat.id;

  const liveOverview = useQuery(api.finances.getOverview, flatId ? { flatId } : 'skip');
  const overview = useCachedQueryData(flatId ? `finances:overview:${flatId}` : null, liveOverview);
  const setSimplifyDebts = useMutation(api.finances.setSimplifyDebts);
  const removeExpense = useMutation(api.finances.removeExpense);
  const toggleRecurringExpense = useMutation(api.finances.toggleRecurringExpense);
  const removeRecurringExpense = useMutation(api.finances.removeRecurringExpense);

  const [activeView, setActiveView] = useState<FinancesTabView>('expenses');
  const [searchQuery, setSearchQuery] = useState('');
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
        label: d.toLocaleDateString(locale, { month: 'short', year: 'numeric' }),
      };
    });
  }, [locale, nowMs]);

  const selectedMonthInfo = useMemo(() => {
    const base = new Date(nowMs);
    const target = new Date(base.getFullYear(), base.getMonth() + monthOffset, 1);
    const startMs = target.getTime();
    const endMs = new Date(target.getFullYear(), target.getMonth() + 1, 1).getTime();
    const label = target.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    return { startMs, endMs, label };
  }, [locale, monthOffset, nowMs]);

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

    const labelByKey = new Map<string, string>(
      EXPENSE_CATEGORIES.map((c) => [c.id, t(`expenseCategories.${c.id}`)]),
    );
    const rows = Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([key, cents]) => ({
        key,
        label: labelByKey.get(key) ?? t('expenseCategories.other'),
        cents,
        pct: totalCents > 0 ? Math.round((cents / totalCents) * 100) : 0,
      }));

    return { totalCents, rows };
  }, [overview?.expenses, selectedMonthInfo.endMs, selectedMonthInfo.startMs, t]);

  const currentMonthContributions = useMemo(() => {
    const list = overview?.expenses ?? [];
    const balanceList = overview?.balances ?? [];
    const base = new Date(nowMs);
    const startMs = new Date(base.getFullYear(), base.getMonth(), 1).getTime();
    const endMs = new Date(base.getFullYear(), base.getMonth() + 1, 1).getTime();

    const byPayer = new Map<string, { name: string; cents: number; color: string }>();
    const colorByUser = new Map<string, string>(balanceList.map((b) => [b.userId, b.avatarColor]));

    for (const exp of list) {
      if (exp.isSettlement) continue;
      if (exp.expenseDate < startMs || exp.expenseDate >= endMs) continue;
      const existing = byPayer.get(exp.paidBy);
      if (existing) {
        existing.cents += exp.amountCents;
      } else {
        byPayer.set(exp.paidBy, {
          name: exp.paidByName,
          cents: exp.amountCents,
          color: colorByUser.get(exp.paidBy) ?? colors.accent,
        });
      }
    }

    return Array.from(byPayer.entries())
      .map(([userId, data]) => ({ userId, ...data }))
      .sort((a, b) => b.cents - a.cents);
  }, [colors.accent, nowMs, overview?.balances, overview?.expenses]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  if (myFlat === undefined || overview === undefined || me === undefined) {
    return (
      <ScreenShell title="Finances">
        <TabScreenSkeleton />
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

  function handleSwipeDeleteExpense(expense: (typeof expenses)[number]) {
    const label = expense.isSettlement ? 'this settlement' : `"${expense.title}"`;
    Alert.alert(`Delete ${label}?`, 'Roommate balances will recalculate immediately.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await removeExpense({ expenseId: expense.id });
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              showToast({
                message: expense.isSettlement ? 'Settlement deleted' : `Deleted "${expense.title}"`,
                tone: 'neutral',
              });
            } catch (err) {
              Alert.alert('Error', extractConvexErrorMessage(err, 'Could not delete expense.'));
            }
          })();
        },
      },
    ]);
  }

  async function handleExportCsv() {
    if (expenses.length === 0) {
      showToast({ message: 'No expenses to export yet', tone: 'neutral' });
      return;
    }
    const csv = formatExpensesCsv(expenses, flat.currency);
    await Share.share({
      title: `${flat.name} expenses (${flat.currency})`,
      message: csv,
    });
  }

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const isSearching = normalizedSearch.length > 0;
  const filteredExpenses = isSearching
    ? expenses.filter((exp) => {
        const hay =
          `${exp.title} ${exp.paidByName} ${exp.category ?? ''} ${exp.note ?? ''}`.toLowerCase();
        return hay.includes(normalizedSearch);
      })
    : expenses;

  const standingLabel =
    myBalanceCents > 0
      ? t('finances.youAreOwed')
      : myBalanceCents < 0
        ? t('finances.youOwe')
        : t('finances.allSettled');
  const standingAmount =
    myBalanceCents > 0
      ? `+${formatCents(myBalanceCents, flat.currency, locale)}`
      : myBalanceCents < 0
        ? `-${formatCents(-myBalanceCents, flat.currency, locale)}`
        : formatCents(0, flat.currency, locale);
  const standingColor =
    myBalanceCents > 0 ? 'text-accent' : myBalanceCents < 0 ? 'text-danger' : 'text-ink';

  return (
    <ScreenShell
      title={t('finances.title')}
      searchBar={{
        placeholder: t('finances.searchPlaceholder'),
        onChangeText: setSearchQuery,
      }}
      rightAction={
        Platform.OS !== 'ios' ? (
          <View className="flex-row items-center gap-3 pr-1">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.more')}
              onPress={() => setAndroidMenuOpen(true)}
              hitSlop={8}
              className="p-1 active:opacity-60"
            >
              <MoreHorizontal size={20} color={colors.ink} strokeWidth={2} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                activeView === 'recurring'
                  ? t('finances.addRecurring')
                  : activeView === 'balances'
                    ? t('finances.recordPayment')
                    : t('finances.addFirstExpense')
              }
              onPress={() =>
                router.push(
                  activeView === 'recurring'
                    ? '/recurring-expense-form'
                    : activeView === 'balances'
                      ? '/settle-up'
                      : '/expense-form',
                )
              }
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
            accessibilityLabel={
              activeView === 'recurring'
                ? t('finances.addRecurring')
                : activeView === 'balances'
                  ? t('finances.recordPayment')
                  : t('finances.addFirstExpense')
            }
            onPress={() =>
              router.push(
                activeView === 'recurring'
                  ? '/recurring-expense-form'
                  : activeView === 'balances'
                    ? '/settle-up'
                    : '/expense-form',
              )
            }
          >
            {t('common.add')}
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Menu
            icon="ellipsis"
            title={t('finances.title')}
            accessibilityLabel={t('common.more')}
          >
            <Stack.Toolbar.Label>{t('common.more')}</Stack.Toolbar.Label>
            <Stack.Toolbar.MenuAction
              icon="arrow.triangle.branch"
              isOn={simplifyDebts}
              onPress={() => void handleToggleSimplify(true)}
            >
              {t('finances.simplifyDebts')}
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              icon="arrow.left.arrow.right"
              isOn={!simplifyDebts}
              onPress={() => void handleToggleSimplify(false)}
            >
              {t('finances.pairwiseHeading')}
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              icon="square.and.arrow.up"
              onPress={() => void handleExportCsv()}
            >
              {t('finances.exportCsv')}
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
        {isSearching ? (
          <View>
            <SectionLabel className="mb-2 px-1">
              Matching expenses ({filteredExpenses.length})
            </SectionLabel>
            {filteredExpenses.length === 0 ? (
              <Card className="items-center py-8">
                <Text className="text-sm font-medium text-ink">No matching expenses</Text>
                <Text className="mt-1 text-xs text-ink-muted">
                  Try searching by title, category, or roommate.
                </Text>
              </Card>
            ) : (
              <Card padded={false} className="overflow-hidden">
                {filteredExpenses.map((expense, idx) => (
                  <ExpenseActivityRow
                    key={expense.id}
                    expense={expense}
                    myUserId={myUserId}
                    currency={flat.currency}
                    nowMs={nowMs}
                    showDivider={idx > 0}
                    onPress={() => handleTapExpense(expense)}
                    onDelete={() => handleSwipeDeleteExpense(expense)}
                  />
                ))}
              </Card>
            )}
          </View>
        ) : (
          <>
            {/* Hero Standing + Contribution Bar + Transfers */}
            <Card className="p-5">
              <View className="flex-row items-end justify-between gap-4">
                <View className="min-w-0 flex-1">
                  <Text className="text-[13px] font-medium text-ink-muted">{standingLabel}</Text>
                  <Text
                    className={`mt-0.5 text-[32px] font-bold tracking-tight tabular-nums ${standingColor}`}
                  >
                    {standingAmount}
                  </Text>
                </View>

                {totalSpentThisMonthCents > 0 ? (
                  <View className="items-end pb-1">
                    <Text className="text-[12px] font-medium text-ink-muted">
                      {t('finances.spentThisMonth')}
                    </Text>
                    <Text className="mt-0.5 text-[18px] font-semibold tracking-tight text-ink tabular-nums">
                      {formatCents(totalSpentThisMonthCents, flat.currency, locale)}
                    </Text>
                  </View>
                ) : null}
              </View>

              {currentMonthContributions.length > 0 ? (
                <View className="mt-3.5 gap-2">
                  <View
                    style={{ height: 6, borderRadius: 3, gap: 2 }}
                    className="w-full flex-row overflow-hidden bg-surface-muted"
                  >
                    {currentMonthContributions.map((entry) => (
                      <View
                        key={entry.userId}
                        style={{
                          flex: entry.cents,
                          height: 6,
                          borderRadius: 3,
                          backgroundColor: entry.color,
                        }}
                      />
                    ))}
                  </View>
                  <View className="flex-row flex-wrap items-center gap-x-3.5 gap-y-1">
                    {currentMonthContributions.map((entry) => (
                      <View key={entry.userId} className="flex-row items-center gap-1.5">
                        <View
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 3.5,
                            backgroundColor: entry.color,
                          }}
                        />
                        <Text className="text-[12px] text-ink-muted">
                          {entry.userId === myUserId ? t('common.you') : entry.name}{' '}
                          <Text className="font-semibold text-ink tabular-nums">
                            {formatCents(entry.cents, flat.currency, locale)}
                          </Text>
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {transfers.length > 0 ? (
                <View className="mt-4 gap-3 border-t border-border pt-3.5">
                  {transfers.map((transfer) => {
                    const key = `${transfer.fromUserId}-${transfer.toUserId}`;
                    const involvesMe =
                      transfer.fromUserId === myUserId || transfer.toUserId === myUserId;

                    return (
                      <View key={key} className="flex-row items-center justify-between gap-3">
                        <View className="flex-row items-center gap-3">
                          <View className="flex-row items-center gap-1.5">
                            <Avatar
                              name={transfer.fromName}
                              username={transfer.fromUsername}
                              color={transfer.fromAvatarColor}
                              size="sm"
                            />
                            <ArrowRight size={14} color={colors.inkMuted} strokeWidth={2.25} />
                            <Avatar
                              name={transfer.toName}
                              username={transfer.toUsername}
                              color={transfer.toAvatarColor}
                              size="sm"
                            />
                          </View>
                          <Text className="text-[16px] font-semibold text-ink tabular-nums">
                            {formatCents(transfer.amountCents, flat.currency, locale)}
                          </Text>
                        </View>

                        <Button
                          label={t('finances.settleUp')}
                          variant={involvesMe ? 'primary' : 'secondary'}
                          size="sm"
                          onPress={() => handleOpenSettle(transfer)}
                          className="px-3.5 py-1.5"
                        />
                      </View>
                    );
                  })}
                </View>
              ) : (
                <View className="mt-4 flex-row items-center gap-2 border-t border-border pt-3">
                  <CheckCircle2 size={15} color={colors.accent} strokeWidth={2.2} />
                  <Text className="text-[13px] font-medium text-ink-muted">
                    {t('finances.noTransfersTitle')}
                  </Text>
                </View>
              )}
            </Card>

            <SegmentedControl options={tabOptions} value={activeView} onChange={setActiveView} />

            {activeView === 'expenses' ? (
              expenses.length === 0 ? (
                <Card className="items-center py-9">
                  <View className="mb-3 h-11 w-11 items-center justify-center rounded-full bg-surface-muted">
                    <Receipt size={20} color={colors.inkMuted} strokeWidth={1.75} />
                  </View>
                  <Text className="text-base font-semibold text-ink">
                    {t('finances.noExpensesTitle')}
                  </Text>
                  <Text className="mt-1 text-center text-sm text-ink-muted">
                    {t('finances.noExpensesSubtitle')}
                  </Text>
                  <Button
                    label={t('finances.addFirstExpense')}
                    size="sm"
                    onPress={() => router.push('/expense-form')}
                    className="mt-4 px-5"
                  />
                </Card>
              ) : (
                <View className="gap-5">
                  <View>
                    <View className="mb-2 flex-row items-center justify-between px-1">
                      <SectionLabel>{t('finances.spendingBreakdown')}</SectionLabel>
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
                          {t('finances.noExpensesInMonth', { month: selectedMonthInfo.label })}
                        </Text>
                      ) : (
                        <View className="gap-3">
                          <View className="flex-row items-baseline justify-between">
                            <Text className="text-xs font-medium text-ink-muted">
                              {t('finances.totalSpent')}
                            </Text>
                            <Text className="text-lg font-bold text-ink tabular-nums">
                              {formatCents(monthlyBreakdown.totalCents, flat.currency, locale)}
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
                                  {formatCents(row.cents, flat.currency, locale)} ({row.pct}%)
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
                    <SectionLabel className="mb-2 px-1">
                      {t('finances.recentActivity')}
                    </SectionLabel>
                    <Card padded={false} className="overflow-hidden">
                      {expenses.map((expense, idx) => (
                        <ExpenseActivityRow
                          key={expense.id}
                          expense={expense}
                          myUserId={myUserId}
                          currency={flat.currency}
                          nowMs={nowMs}
                          showDivider={idx > 0}
                          onPress={() => handleTapExpense(expense)}
                          onDelete={() => handleSwipeDeleteExpense(expense)}
                        />
                      ))}
                    </Card>
                  </View>
                </View>
              )
            ) : activeView === 'balances' ? (
              <View className="gap-4">
                <View>
                  <SectionLabel className="mb-2 px-1">{t('finances.balancesHeading')}</SectionLabel>

                  <Card className="p-4">
                    <View className="gap-3.5">
                      {balances.map((entry) => {
                        const isMe = entry.userId === myUserId;
                        const net = entry.netBalanceCents;
                        const signed =
                          net > 0
                            ? `+${formatCents(net, flat.currency, locale)}`
                            : net < 0
                              ? `-${formatCents(-net, flat.currency, locale)}`
                              : formatCents(0, flat.currency, locale);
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
                                  {isMe ? ` (${t('common.you')})` : ''}
                                </Text>
                              </View>
                              <Text
                                className={`text-sm font-semibold tabular-nums ${balanceColor}`}
                              >
                                {signed}
                              </Text>
                            </View>

                            <View
                              style={{ height: 6, borderRadius: 3 }}
                              className="flex-row overflow-hidden bg-surface-muted"
                            >
                              <View className="flex-1 items-end">
                                {net < 0 ? (
                                  <View
                                    style={{
                                      height: 6,
                                      borderTopLeftRadius: 3,
                                      borderBottomLeftRadius: 3,
                                      width: `${Math.round(ratio * 100)}%`,
                                    }}
                                    className="bg-danger"
                                  />
                                ) : null}
                              </View>
                              <View className="w-px bg-border" />
                              <View className="flex-1 items-start">
                                {net > 0 ? (
                                  <View
                                    style={{
                                      height: 6,
                                      borderTopRightRadius: 3,
                                      borderBottomRightRadius: 3,
                                      width: `${Math.round(ratio * 100)}%`,
                                    }}
                                    className="bg-accent"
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
              </View>
            ) : (
              <View className="gap-4">
                {recurringExpenses.length === 0 ? (
                  <Card className="items-center py-9">
                    <View className="mb-3 h-11 w-11 items-center justify-center rounded-full bg-surface-muted">
                      <Repeat size={20} color={colors.inkMuted} strokeWidth={1.75} />
                    </View>
                    <Text className="text-base font-semibold text-ink">
                      {t('finances.noRecurringTitle')}
                    </Text>
                    <Text className="mt-1 text-center text-sm text-ink-muted">
                      {t('finances.noRecurringSubtitle')}
                    </Text>
                    <Button
                      label={t('finances.addRecurring')}
                      size="sm"
                      onPress={() => router.push('/recurring-expense-form')}
                      className="mt-4 px-5"
                    />
                  </Card>
                ) : (
                  <>
                    <View>
                      <SectionLabel className="mb-2 px-1">
                        {t('finances.recurringHeading')}
                      </SectionLabel>
                      <Card padded={false} className="overflow-hidden">
                        {recurringExpenses.map((bill, idx) => (
                          <RecurringBillRow
                            key={bill.id}
                            bill={bill}
                            currency={flat.currency}
                            showDivider={idx > 0}
                            onEdit={() =>
                              router.push({
                                pathname: '/recurring-expense-form',
                                params: { recurringExpenseId: bill.id },
                              })
                            }
                            onToggle={(next) => void handleToggleRecurring(bill.id, next)}
                            onDelete={() => handleDeleteRecurring(bill.id, bill.title)}
                          />
                        ))}
                      </Card>
                    </View>
                  </>
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {Platform.OS !== 'ios' ? (
        <AndroidMenuSheet
          visible={androidMenuOpen}
          title={t('finances.title')}
          options={[
            {
              label: t('finances.simplifyDebts'),
              selected: simplifyDebts,
              onPress: () => void handleToggleSimplify(true),
            },
            {
              label: t('finances.pairwiseHeading'),
              selected: !simplifyDebts,
              onPress: () => void handleToggleSimplify(false),
            },
            {
              label: t('finances.exportCsv'),
              onPress: () => void handleExportCsv(),
            },
          ]}
          onClose={() => setAndroidMenuOpen(false)}
        />
      ) : null}
    </ScreenShell>
  );
}

function ExpenseActivityRow({
  expense,
  myUserId,
  currency,
  nowMs,
  showDivider,
  onPress,
  onDelete,
}: {
  expense: {
    id: Id<'expenses'>;
    title: string;
    amountCents: number;
    paidBy: Id<'users'>;
    paidByName: string;
    category?: string;
    expenseDate: number;
    isSettlement: boolean;
    recurringExpenseId?: Id<'recurringExpenses'>;
    splits: readonly {
      userId: Id<'users'>;
      name?: string;
      shareCents: number;
    }[];
  };
  myUserId: Id<'users'>;
  currency: string;
  nowMs: number;
  showDivider: boolean;
  onPress: () => void;
  onDelete: () => void;
}) {
  const colors = useThemeColors();
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const swipeableRef = useRef<SwipeableMethods>(null);
  const recipientName = expense.splits[0]?.name ?? t('common.roommate');
  const impact = getUserExpenseImpact(expense, myUserId);
  const accentIcon = expense.isSettlement || Boolean(expense.recurringExpenseId);

  return (
    <ReanimatedSwipeable
      ref={swipeableRef}
      overshootRight={false}
      friction={2}
      rightThreshold={48}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Delete ${expense.title}`}
          onPress={() => {
            swipeableRef.current?.close();
            onDelete();
          }}
          className="w-20 items-center justify-center bg-danger active:opacity-85"
        >
          <Trash2 size={18} color="#ffffff" strokeWidth={2.2} />
          <Text className="mt-0.5 text-[11px] font-semibold text-white">{t('common.delete')}</Text>
        </Pressable>
      )}
    >
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        className={`flex-row items-center gap-3 bg-surface px-4 py-3 active:bg-surface-muted ${
          showDivider ? 'border-t border-border' : ''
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
              ? t('finances.paidRecipient', {
                  payer: expense.paidByName,
                  recipient: recipientName,
                })
              : expense.title}
          </Text>
          <Text className="mt-0.5 text-xs text-ink-muted" numberOfLines={1}>
            {expense.isSettlement
              ? `${t('finances.settlementLabel')}, ${formatShortDate(expense.expenseDate, nowMs, locale)}`
              : `${t('finances.paidBySummary', { name: expense.paidBy === myUserId ? t('common.you') : expense.paidByName })}, ${formatShortDate(expense.expenseDate, nowMs, locale)}`}
          </Text>
        </View>

        <View className="items-end">
          <Text
            className={`text-[15px] font-semibold tabular-nums ${
              expense.isSettlement ? 'text-accent' : 'text-ink'
            }`}
          >
            {formatCents(expense.amountCents, currency, locale)}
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
                ? t('finances.youLent', {
                    amount: formatCents(impact.amountCents, currency, locale),
                  })
                : impact.kind === 'owe'
                  ? t('finances.youBorrowed', {
                      amount: formatCents(impact.amountCents, currency, locale),
                    })
                  : impact.kind === 'uninvolved'
                    ? t('finances.notInvolved')
                    : t('common.you')}
            </Text>
          ) : null}
        </View>
      </Pressable>
    </ReanimatedSwipeable>
  );
}

function RecurringBillRow({
  bill,
  currency,
  showDivider,
  onEdit,
  onToggle,
  onDelete,
}: {
  bill: {
    id: Id<'recurringExpenses'>;
    title: string;
    amountCents: number;
    paidByName: string;
    category?: string;
    participantCount: number;
    dayOfMonth: number;
    cadence?: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
    active: boolean;
  };
  currency: string;
  showDivider: boolean;
  onEdit: () => void;
  onToggle: (next: boolean) => void;
  onDelete: () => void;
}) {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const swipeableRef = useRef<SwipeableMethods>(null);

  return (
    <ReanimatedSwipeable
      ref={swipeableRef}
      overshootRight={false}
      friction={2}
      rightThreshold={48}
      renderRightActions={() => (
        <View className="flex-row">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={bill.active ? `Pause ${bill.title}` : `Resume ${bill.title}`}
            onPress={() => {
              swipeableRef.current?.close();
              onToggle(!bill.active);
            }}
            className={`w-20 items-center justify-center active:opacity-85 ${
              bill.active ? 'bg-secondary' : 'bg-accent'
            }`}
          >
            {bill.active ? (
              <Pause size={17} color="#ffffff" strokeWidth={2.2} />
            ) : (
              <Play size={17} color="#ffffff" strokeWidth={2.2} />
            )}
            <Text className="mt-0.5 text-[11px] font-semibold text-white">
              {bill.active ? t('finances.pause') : t('finances.resume')}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete ${bill.title}`}
            onPress={() => {
              swipeableRef.current?.close();
              onDelete();
            }}
            className="w-20 items-center justify-center bg-danger active:opacity-85"
          >
            <Trash2 size={18} color="#ffffff" strokeWidth={2.2} />
            <Text className="mt-0.5 text-[11px] font-semibold text-white">Delete</Text>
          </Pressable>
        </View>
      )}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit ${bill.title}`}
        onPress={onEdit}
        className={`flex-row items-center gap-3 bg-surface px-4 py-3 active:bg-surface-muted ${
          showDivider ? 'border-t border-border' : ''
        }`}
      >
        <View
          className={`h-9 w-9 items-center justify-center rounded-full bg-surface-muted ${
            bill.active ? '' : 'opacity-45'
          }`}
        >
          <CategoryIcon
            category={bill.category}
            isSettlement={false}
            isRecurring
            color={colors.inkMuted}
          />
        </View>

        <View className="min-w-0 flex-1 pr-2">
          <Text
            className={`text-[15px] font-medium ${bill.active ? 'text-ink' : 'text-ink-muted'}`}
            numberOfLines={1}
          >
            {bill.title}
          </Text>
          <Text className="mt-0.5 text-xs text-ink-muted" numberOfLines={1}>
            Paid by {bill.paidByName},{' '}
            {bill.cadence === 'weekly'
              ? 'Weekly'
              : bill.cadence === 'biweekly'
                ? 'Every 2 weeks'
                : bill.cadence === 'quarterly'
                  ? `Quarterly (${formatDayOfMonth(bill.dayOfMonth)})`
                  : bill.cadence === 'yearly'
                    ? `Yearly (${formatDayOfMonth(bill.dayOfMonth)})`
                    : `Monthly (${formatDayOfMonth(bill.dayOfMonth)})`}
          </Text>
        </View>

        <View className="items-end">
          <Text
            className={`text-[15px] font-semibold tabular-nums ${
              bill.active ? 'text-ink' : 'text-ink-muted'
            }`}
          >
            {formatCents(bill.amountCents, currency)}
          </Text>
          <Text className="mt-0.5 text-[11px] font-medium text-ink-muted">
            {bill.active
              ? `${bill.participantCount} ${bill.participantCount === 1 ? 'person' : 'people'}`
              : 'Paused'}
          </Text>
        </View>
      </Pressable>
    </ReanimatedSwipeable>
  );
}
