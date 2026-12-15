import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Calendar, Check, Clock, Repeat, Tag, Trash2, Users, Wallet } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import {
  Avatar,
  Button,
  Card,
  NativeMenuPicker,
  NativeSwitch,
  SheetContainer,
  SheetHeader,
  useToast,
} from '@/components/ui';
import type { NativeMenuPickerOption } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  EXPENSE_CATEGORIES,
  evaluateAmountExpressionToCents,
  formatDayOfMonth,
  hasMathOperator,
  inferExpenseCategory,
  splitByPercentCents,
  splitBySharesCents,
  type FinanceSplitType,
} from '@/domain/finances/splits';
import { formatCents, parseCurrencyAmountToCents } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { parseNumericWeight, resolveSplitState } from '@/features/finances/split-editor';
import { useThemeColors } from '@/lib/theme';

type RecurringCadence = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

const DAY_PRESETS = [1, 5, 10, 15, 20, 28] as const;

function getCurrencySymbol(currency: string): string {
  switch (currency.toUpperCase()) {
    case 'EUR':
      return '€';
    case 'USD':
      return '$';
    case 'GBP':
      return '£';
    case 'CHF':
      return 'CHF';
    default:
      return currency;
  }
}

export default function RecurringExpenseFormModal() {
  const colors = useThemeColors();
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const { showToast } = useToast();

  const splitMenuOptions: readonly NativeMenuPickerOption[] = [
    { value: 'equal', label: t('finances.form.splitEqually') },
    { value: 'custom', label: t('finances.form.splitExact') },
    { value: 'shares', label: t('finances.form.splitShares') },
    { value: 'percent', label: t('finances.form.splitPercent') },
  ];

  const categoryMenuOptions: readonly NativeMenuPickerOption[] = [
    { value: 'none', label: t('common.none') },
    ...EXPENSE_CATEGORIES.map((c) => ({ value: c.id, label: t(`expenseCategories.${c.id}`) })),
  ];

  const cadenceMenuOptions: readonly NativeMenuPickerOption[] = [
    { value: 'monthly', label: t('cadences.monthly') },
    { value: 'quarterly', label: t('cadences.quarterly') },
    { value: 'yearly', label: t('cadences.yearly') },
    { value: 'biweekly', label: t('cadences.biweekly') },
    { value: 'weekly', label: t('cadences.weekly') },
  ];

  const dayMenuOptions: readonly NativeMenuPickerOption[] = [
    ...DAY_PRESETS.map((d) => ({ value: String(d), label: formatDayOfMonth(d, locale) })),
    { value: 'custom', label: t('common.custom') },
  ];
  const params = useLocalSearchParams<{ recurringExpenseId?: string }>();
  const recurringExpenseId =
    typeof params.recurringExpenseId === 'string'
      ? (params.recurringExpenseId as Id<'recurringExpenses'>)
      : undefined;

  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const flatId = myFlat?.flat.id;
  const overview = useQuery(api.finances.getOverview, flatId ? { flatId } : 'skip');

  const createRecurring = useMutation(api.finances.createRecurringExpense);
  const updateRecurring = useMutation(api.finances.updateRecurringExpense);
  const toggleRecurring = useMutation(api.finances.toggleRecurringExpense);
  const removeRecurring = useMutation(api.finances.removeRecurringExpense);

  const existingBill = recurringExpenseId
    ? overview?.recurringExpenses.find((b) => b.id === recurringExpenseId)
    : undefined;

  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [amountOverride, setAmountOverride] = useState<string | null>(null);
  const [categoryOverride, setCategoryOverride] = useState<string | null | undefined>(undefined);
  const [cadenceOverride, setCadenceOverride] = useState<RecurringCadence | null>(null);
  const [dayOverride, setDayOverride] = useState<string | null>(null);
  const [customDayMode, setCustomDayMode] = useState(false);
  const [paidByOverride, setPaidByOverride] = useState<Id<'users'> | null>(null);
  const [splitTypeOverride, setSplitTypeOverride] = useState<FinanceSplitType | null>(null);
  const [excludedIdsOverride, setExcludedIdsOverride] = useState<Id<'users'>[] | null>(null);
  const [customInputsOverride, setCustomInputsOverride] = useState<Record<string, string> | null>(
    null,
  );
  const [weightInputsOverride, setWeightInputsOverride] = useState<Record<string, string> | null>(
    null,
  );
  const [createFirstNow, setCreateFirstNow] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (myFlat === undefined || me === undefined || (recurringExpenseId && overview === undefined)) {
    return (
      <SheetContainer>
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" />
        </View>
      </SheetContainer>
    );
  }

  if (myFlat === null || me === null) {
    return null;
  }

  const { flat, members } = myFlat;
  const isEditing = Boolean(existingBill);
  const splitPresets = overview?.splitPresets ?? [];

  const title = titleOverride ?? existingBill?.title ?? '';
  const amountInput =
    amountOverride ?? (existingBill ? (existingBill.amountCents / 100).toFixed(2) : '');
  const inferredCategory =
    !isEditing && categoryOverride === undefined ? inferExpenseCategory(title) : undefined;
  const category =
    categoryOverride === undefined
      ? existingBill
        ? existingBill.category
        : (inferredCategory ?? 'rent')
      : (categoryOverride ?? undefined);
  const cadence: RecurringCadence = cadenceOverride ?? existingBill?.cadence ?? 'monthly';
  const needsDayOfMonth = cadence === 'monthly' || cadence === 'quarterly' || cadence === 'yearly';
  const dayValue = dayOverride ?? String(existingBill?.dayOfMonth ?? 1);
  const paidBy = paidByOverride ?? existingBill?.paidBy ?? me.id;
  const splitType: FinanceSplitType = splitTypeOverride ?? existingBill?.splitType ?? 'equal';

  const defaultExcludedIds = existingBill
    ? members.map((m) => m.userId).filter((uid) => !existingBill.participantIds.includes(uid))
    : [];
  const excludedIds = excludedIdsOverride ?? defaultExcludedIds;

  const defaultCustomInputs: Record<string, string> = {};
  if (existingBill?.customSharesCents) {
    for (const [uid, cents] of Object.entries(existingBill.customSharesCents)) {
      defaultCustomInputs[uid] = (cents / 100).toFixed(2);
    }
  }
  const customInputs = customInputsOverride ?? defaultCustomInputs;

  const defaultWeightInputs: Record<string, string> = {};
  if (existingBill?.splitWeights) {
    for (const [uid, weight] of Object.entries(existingBill.splitWeights)) {
      defaultWeightInputs[uid] = String(weight);
    }
  } else {
    for (const m of members) {
      defaultWeightInputs[m.userId] = splitType === 'shares' ? '1' : '';
    }
  }
  const weightInputs = weightInputsOverride ?? defaultWeightInputs;

  const amountCents = evaluateAmountExpressionToCents(amountInput);
  const showMathPreview = hasMathOperator(amountInput) && amountCents !== null;
  const parsedDay = Number.parseInt(dayValue, 10);
  const dayValid =
    !needsDayOfMonth || (Number.isInteger(parsedDay) && parsedDay >= 1 && parsedDay <= 28);
  const matchingDayOption =
    !customDayMode && DAY_PRESETS.includes(parsedDay as (typeof DAY_PRESETS)[number])
      ? String(parsedDay)
      : 'custom';
  const showCustomDay = needsDayOfMonth && matchingDayOption === 'custom';

  const splitResolution = resolveSplitState({
    splitType,
    amountCents,
    members,
    excludedIds,
    customInputs,
    weightInputs,
  });

  const canSubmit =
    !pending &&
    title.trim().length > 0 &&
    amountCents !== null &&
    dayValid &&
    splitResolution.valid;

  const paidByOptions: NativeMenuPickerOption[] = members.map((member) => ({
    value: member.userId,
    label: member.userId === me.id ? 'You' : (member.name ?? `@${member.username}`),
  }));

  const selectedIds = members.map((m) => m.userId).filter((uid) => !excludedIds.includes(uid));

  const perPersonCents =
    splitType === 'equal' && amountCents !== null && selectedIds.length > 0
      ? Math.round(amountCents / selectedIds.length)
      : null;

  const customSumCents = members.reduce((sum, m) => {
    const raw = (customInputs[m.userId] ?? '').trim();
    const cents = raw.length === 0 ? 0 : (parseCurrencyAmountToCents(raw) ?? 0);
    return sum + cents;
  }, 0);
  const customDiffCents = amountCents !== null ? amountCents - customSumCents : null;

  const parsedWeights = members.map((m) => ({
    userId: m.userId,
    weight: parseNumericWeight(weightInputs[m.userId] ?? ''),
  }));
  const totalWeight = parsedWeights.reduce((sum, w) => sum + Math.max(0, w.weight), 0);

  const previewMap = new Map<string, number>();
  if (amountCents !== null && (splitType === 'shares' || splitType === 'percent')) {
    const hasInvalid = parsedWeights.some((w) => w.weight < 0);
    if (!hasInvalid && totalWeight > 0) {
      try {
        const allocations =
          splitType === 'shares'
            ? splitBySharesCents(amountCents, parsedWeights)
            : splitByPercentCents(amountCents, parsedWeights);
        for (const a of allocations) {
          previewMap.set(a.userId, a.shareCents);
        }
      } catch {
        // Incomplete percent sum
      }
    }
  }

  function toggleParticipant(userId: Id<'users'>) {
    void Haptics.selectionAsync();
    setExcludedIdsOverride(
      excludedIds.includes(userId)
        ? excludedIds.filter((id) => id !== userId)
        : [...excludedIds, userId],
    );
  }

  function applyPreset(preset: (typeof splitPresets)[number]) {
    void Haptics.selectionAsync();
    setSplitTypeOverride(preset.splitType);
    const nextWeights: Record<string, string> = {};
    for (const m of members) {
      const w = preset.weights[m.userId];
      nextWeights[m.userId] = w !== undefined ? String(w) : '0';
    }
    setWeightInputsOverride(nextWeights);
    showToast({ message: `Applied "${preset.name}"`, tone: 'neutral' });
  }

  async function handleSubmit() {
    if (!canSubmit || amountCents === null) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      const sharedPayload = {
        title: title.trim(),
        amountCents,
        paidBy,
        category,
        splitType,
        participantIds: splitResolution.participantIds,
        customSplits: splitResolution.customSplits,
        weightedSplits: splitResolution.weightedSplits,
        dayOfMonth: needsDayOfMonth ? parsedDay : 1,
        cadence,
      };

      if (existingBill) {
        await updateRecurring({
          recurringExpenseId: existingBill.id,
          ...sharedPayload,
        });
      } else {
        await createRecurring({
          flatId: flat.id,
          ...sharedPayload,
          createFirstNow,
        });
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not save recurring bill.'));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPending(false);
    }
  }

  function handleDelete() {
    if (!existingBill || pending) return;
    Alert.alert(
      `Delete "${existingBill.title}"?`,
      'Future bills will stop generating. Past expenses remain in the ledger.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setPending(true);
              try {
                await removeRecurring({ recurringExpenseId: existingBill.id });
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                showToast({ message: `Deleted "${existingBill.title}"`, tone: 'neutral' });
                router.back();
              } catch (err) {
                setError(extractConvexErrorMessage(err, 'Could not delete recurring bill.'));
                setPending(false);
              }
            })();
          },
        },
      ],
    );
  }

  return (
    <SheetContainer>
      <SheetHeader
        title={isEditing ? t('modals.editRecurringBill') : t('modals.newRecurringBill')}
        canSave={canSubmit}
        saving={pending}
        saveLabel={t('common.save')}
        onSave={() => void handleSubmit()}
      />

      <KeyboardAwareScrollView
        className="flex-1"
        bottomOffset={24}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 16 }}
      >
        {/* Hero Amount + Bill Name Card */}
        <Card padded={false} className="overflow-hidden">
          <View className="flex-row items-baseline gap-1.5 px-4 pt-3.5 pb-2.5">
            <Text className="text-[26px] font-semibold text-ink-muted">
              {getCurrencySymbol(flat.currency)}
            </Text>
            <TextInput
              value={amountInput}
              onChangeText={setAmountOverride}
              placeholder="0.00"
              placeholderTextColor={colors.inkMuted}
              keyboardType="numbers-and-punctuation"
              autoFocus={!isEditing}
              editable={!pending}
              style={{ paddingHorizontal: 0, paddingVertical: 2 }}
              className="flex-1 text-[38px] font-bold tracking-tight text-ink tabular-nums"
            />
            {showMathPreview && amountCents !== null ? (
              <Text className="text-sm font-semibold text-accent tabular-nums">
                = {formatCents(amountCents, flat.currency)}
              </Text>
            ) : null}
          </View>

          <View className="border-t border-border px-4 py-3">
            <TextInput
              value={title}
              onChangeText={setTitleOverride}
              placeholder={t('finances.recurringForm.titlePlaceholder')}
              placeholderTextColor={colors.inkMuted}
              editable={!pending}
              style={{ paddingHorizontal: 0, paddingVertical: 2 }}
              className="text-[17px] font-medium text-ink"
            />
          </View>
        </Card>

        {/* Grouped Details Card */}
        <Card padded={false} className="overflow-hidden">
          {/* Paid by */}
          <View className="h-13 flex-row items-center justify-between px-4">
            <View className="flex-row items-center gap-2.5">
              <Wallet size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">{t('finances.form.paidBy')}</Text>
            </View>
            <NativeMenuPicker
              title={t('finances.form.paidBy')}
              value={paidBy}
              options={paidByOptions}
              disabled={pending}
              onChange={(next) => setPaidByOverride(next as Id<'users'>)}
            />
          </View>

          {/* Split + Presets + Unified Checklist */}
          <View className="border-t border-border">
            <View className="h-13 flex-row items-center justify-between px-4">
              <View className="flex-row items-center gap-2.5">
                <Users size={16} color={colors.inkMuted} strokeWidth={2} />
                <Text className="text-[15px] font-medium text-ink">{t('finances.form.split')}</Text>
              </View>
              <NativeMenuPicker
                title={t('finances.form.split')}
                value={splitType}
                options={splitMenuOptions}
                disabled={pending}
                onChange={(next) => setSplitTypeOverride(next as FinanceSplitType)}
              />
            </View>

            <View className="bg-surface-muted/30">
              {splitPresets.length > 0 ? (
                <View className="flex-row flex-wrap items-center gap-1.5 border-t border-border/60 py-2 pr-4 pl-10">
                  {splitPresets.map((preset) => (
                    <Pressable
                      key={preset.id}
                      accessibilityRole="button"
                      onPress={() => applyPreset(preset)}
                      className="rounded-full bg-surface px-2.5 py-1 active:opacity-70"
                    >
                      <Text className="text-xs font-medium text-ink">{preset.name}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {members.map((member) => {
                const displayName =
                  member.userId === me.id ? 'You' : (member.name ?? `@${member.username}`);

                if (splitType === 'equal') {
                  const included = !excludedIds.includes(member.userId);
                  return (
                    <Pressable
                      key={member.membershipId}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: included }}
                      disabled={pending}
                      onPress={() => toggleParticipant(member.userId)}
                      className="flex-row items-center justify-between border-t border-border/60 py-2.5 pr-4 pl-10 active:bg-surface-muted/60"
                    >
                      <View className="flex-row items-center gap-2.5">
                        <Avatar
                          name={member.name}
                          username={member.username}
                          color={member.avatarColor}
                          size="sm"
                        />
                        <Text
                          className={`text-[14px] font-medium ${
                            included ? 'text-ink' : 'text-ink-muted line-through'
                          }`}
                        >
                          {displayName}
                        </Text>
                      </View>
                      <View className="flex-row items-center gap-2.5">
                        <Text
                          className={`text-xs font-semibold tabular-nums ${
                            included ? 'text-ink-muted' : 'text-ink-muted/50'
                          }`}
                        >
                          {included && perPersonCents !== null
                            ? formatCents(perPersonCents, flat.currency)
                            : '—'}
                        </Text>
                        <View
                          className={`h-5 w-5 items-center justify-center rounded-full ${
                            included ? 'bg-accent' : 'border border-border bg-surface'
                          }`}
                        >
                          {included ? <Check size={12} color="#ffffff" strokeWidth={3} /> : null}
                        </View>
                      </View>
                    </Pressable>
                  );
                }

                if (splitType === 'custom') {
                  return (
                    <View
                      key={member.membershipId}
                      className="flex-row items-center justify-between border-t border-border/60 py-2 pr-4 pl-10"
                    >
                      <View className="flex-row items-center gap-2.5">
                        <Avatar
                          name={member.name}
                          username={member.username}
                          color={member.avatarColor}
                          size="sm"
                        />
                        <Text className="text-[14px] font-medium text-ink">{displayName}</Text>
                      </View>
                      <TextInput
                        value={customInputs[member.userId] ?? ''}
                        onChangeText={(value) =>
                          setCustomInputsOverride({ ...customInputs, [member.userId]: value })
                        }
                        placeholder="0.00"
                        placeholderTextColor={colors.inkMuted}
                        keyboardType="decimal-pad"
                        editable={!pending}
                        className="w-24 rounded-lg bg-surface px-3 py-1.5 text-right text-[14px] font-semibold text-ink tabular-nums"
                      />
                    </View>
                  );
                }

                const previewCents = previewMap.get(member.userId);
                return (
                  <View
                    key={member.membershipId}
                    className="flex-row items-center justify-between border-t border-border/60 py-2 pr-4 pl-10"
                  >
                    <View className="flex-1 flex-row items-center gap-2.5 pr-2">
                      <Avatar
                        name={member.name}
                        username={member.username}
                        color={member.avatarColor}
                        size="sm"
                      />
                      <View>
                        <Text className="text-[14px] font-medium text-ink">{displayName}</Text>
                        {previewCents !== undefined ? (
                          <Text className="text-xs text-ink-muted tabular-nums">
                            {formatCents(previewCents, flat.currency)}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    <View className="flex-row items-center gap-1.5">
                      <TextInput
                        value={weightInputs[member.userId] ?? ''}
                        onChangeText={(value) =>
                          setWeightInputsOverride({ ...weightInputs, [member.userId]: value })
                        }
                        placeholder={splitType === 'shares' ? '1' : '0'}
                        placeholderTextColor={colors.inkMuted}
                        keyboardType="decimal-pad"
                        editable={!pending}
                        className="w-20 rounded-lg bg-surface px-3 py-1.5 text-right text-[14px] font-semibold text-ink tabular-nums"
                      />
                      <Text className="w-4 text-xs font-semibold text-ink-muted">
                        {splitType === 'percent' ? '%' : '×'}
                      </Text>
                    </View>
                  </View>
                );
              })}

              {splitType === 'equal' && selectedIds.length === 0 ? (
                <Text className="border-t border-border/60 py-2 pr-4 pl-10 text-xs font-medium text-danger">
                  Select at least one person to split with.
                </Text>
              ) : splitType === 'custom' && customDiffCents !== null ? (
                <Text
                  className={`border-t border-border/60 py-2 pr-4 pl-10 text-xs font-medium tabular-nums ${
                    customDiffCents === 0 ? 'text-accent' : 'text-danger'
                  }`}
                >
                  {customDiffCents === 0
                    ? 'Exact amounts match total'
                    : customDiffCents > 0
                      ? `${formatCents(customDiffCents, flat.currency)} left to assign`
                      : `Over by ${formatCents(-customDiffCents, flat.currency)}`}
                </Text>
              ) : splitType === 'shares' || splitType === 'percent' ? (
                <Text
                  className={`border-t border-border/60 py-2 pr-4 pl-10 text-xs font-medium tabular-nums ${
                    splitType === 'percent'
                      ? Math.abs(totalWeight - 100) <= 0.01
                        ? 'text-accent'
                        : 'text-danger'
                      : totalWeight > 0
                        ? 'text-ink-muted'
                        : 'text-danger'
                  }`}
                >
                  {splitType === 'percent'
                    ? `Total: ${Number(totalWeight.toFixed(2))}% (must equal 100%)`
                    : `Total: ${Number(totalWeight.toFixed(2))} shares`}
                </Text>
              ) : null}
            </View>
          </View>

          {/* Repeat cadence */}
          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Repeat size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">
                {t('finances.recurringForm.cadence')}
              </Text>
            </View>
            <NativeMenuPicker
              title={t('finances.recurringForm.cadence')}
              value={cadence}
              options={cadenceMenuOptions}
              disabled={pending}
              onChange={(next) => setCadenceOverride(next as RecurringCadence)}
            />
          </View>

          {/* Day of month (Monthly / Quarterly / Yearly only) */}
          {needsDayOfMonth ? (
            <>
              <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
                <View className="flex-row items-center gap-2.5">
                  <Calendar size={16} color={colors.inkMuted} strokeWidth={2} />
                  <Text className="text-[15px] font-medium text-ink">
                    {t('finances.recurringForm.dayOfMonth')}
                  </Text>
                </View>
                <NativeMenuPicker
                  title={t('finances.recurringForm.dayOfMonth')}
                  value={matchingDayOption}
                  options={dayMenuOptions}
                  disabled={pending}
                  onChange={(next) => {
                    if (next === 'custom') {
                      setCustomDayMode(true);
                    } else {
                      setCustomDayMode(false);
                      setDayOverride(next);
                    }
                  }}
                />
              </View>

              {showCustomDay ? (
                <View className="flex-row items-center justify-between border-t border-border/60 bg-surface-muted/30 px-4 py-2.5">
                  <Text className="text-sm text-ink-muted">
                    {t('finances.recurringForm.dayOfMonth')} (1–28)
                  </Text>
                  <TextInput
                    value={dayValue}
                    onChangeText={(text) => setDayOverride(text.replace(/[^0-9]/g, ''))}
                    keyboardType="number-pad"
                    editable={!pending}
                    className="w-16 rounded-lg bg-surface px-2.5 py-1 text-center text-[14px] font-semibold text-ink tabular-nums"
                  />
                </View>
              ) : null}
            </>
          ) : null}

          {/* Category */}
          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Tag size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">{t('common.category')}</Text>
            </View>
            <NativeMenuPicker
              title={t('common.category')}
              value={category ?? 'none'}
              options={categoryMenuOptions}
              disabled={pending}
              onChange={(next) => setCategoryOverride(next === 'none' ? null : next)}
            />
          </View>

          {/* Active toggle (Edit) or Log first entry today (Create) */}
          {isEditing && existingBill ? (
            <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
              <View className="flex-row items-center gap-2.5">
                <Clock size={16} color={colors.inkMuted} strokeWidth={2} />
                <Text className="text-[15px] font-medium text-ink">Active</Text>
              </View>
              <NativeSwitch
                value={existingBill.active}
                disabled={pending}
                onValueChange={(next) => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  void toggleRecurring({ recurringExpenseId: existingBill.id, active: next });
                }}
              />
            </View>
          ) : (
            <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
              <View className="flex-row items-center gap-2.5">
                <Clock size={16} color={colors.inkMuted} strokeWidth={2} />
                <Text className="text-[15px] font-medium text-ink">Log first entry today</Text>
              </View>
              <NativeSwitch
                value={createFirstNow}
                disabled={pending}
                onValueChange={setCreateFirstNow}
              />
            </View>
          )}
        </Card>

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        {isEditing ? (
          <Button
            label="Delete recurring bill"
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
