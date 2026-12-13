import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Calendar, Check, StickyNote, Tag, Trash2, Users, Wallet } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import {
  Avatar,
  Button,
  Card,
  NativeDatePicker,
  NativeMenuPicker,
  SheetContainer,
  SheetHeader,
} from '@/components/ui';
import type { NativeMenuPickerOption } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  EXPENSE_CATEGORIES,
  evaluateAmountExpressionToCents,
  hasMathOperator,
  splitByPercentCents,
  splitBySharesCents,
  type FinanceSplitType,
} from '@/domain/finances/splits';
import { formatCents, parseCurrencyAmountToCents } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { parseNumericWeight, resolveSplitState } from '@/features/finances/split-editor';
import { useThemeColors } from '@/lib/theme';

const SPLIT_MENU_OPTIONS: readonly NativeMenuPickerOption[] = [
  { value: 'equal', label: 'Equally' },
  { value: 'custom', label: 'Exact amounts' },
  { value: 'shares', label: 'By shares' },
  { value: 'percent', label: 'By percent' },
];

const CATEGORY_MENU_OPTIONS: readonly NativeMenuPickerOption[] = [
  { value: 'none', label: 'None' },
  ...EXPENSE_CATEGORIES.map((c) => ({ value: c.id, label: c.label })),
];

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

export default function ExpenseFormModal() {
  const colors = useThemeColors();
  const params = useLocalSearchParams<{ expenseId?: string }>();
  const expenseId =
    typeof params.expenseId === 'string' ? (params.expenseId as Id<'expenses'>) : undefined;

  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const flatId = myFlat?.flat.id;
  const overview = useQuery(api.finances.getOverview, flatId && expenseId ? { flatId } : 'skip');

  const createExpense = useMutation(api.finances.createExpense);
  const updateExpense = useMutation(api.finances.updateExpense);
  const removeExpense = useMutation(api.finances.removeExpense);

  const existingExpense = expenseId
    ? overview?.expenses.find((e) => e.id === expenseId)
    : undefined;

  const [nowMs] = useState(() => Date.now());
  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [amountOverride, setAmountOverride] = useState<string | null>(null);
  const [paidByOverride, setPaidByOverride] = useState<Id<'users'> | null>(null);
  const [categoryOverride, setCategoryOverride] = useState<string | null | undefined>(undefined);
  const [noteOverride, setNoteOverride] = useState<string | null>(null);
  const [dateMsOverride, setDateMsOverride] = useState<number | null>(null);
  const [splitTypeOverride, setSplitTypeOverride] = useState<FinanceSplitType | null>(null);
  const [excludedIdsOverride, setExcludedIdsOverride] = useState<Id<'users'>[] | null>(null);
  const [customInputsOverride, setCustomInputsOverride] = useState<Record<string, string> | null>(
    null,
  );
  const [weightInputsOverride, setWeightInputsOverride] = useState<Record<string, string> | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (myFlat === undefined || me === undefined || (expenseId && overview === undefined)) {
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
  const isEditing = Boolean(existingExpense);
  const canDelete = existingExpense !== undefined;

  const title = titleOverride ?? existingExpense?.title ?? '';
  const amountInput =
    amountOverride ?? (existingExpense ? (existingExpense.amountCents / 100).toFixed(2) : '');
  const paidBy = paidByOverride ?? existingExpense?.paidBy ?? me.id;
  const category =
    categoryOverride === undefined ? existingExpense?.category : (categoryOverride ?? undefined);
  const note = noteOverride ?? existingExpense?.note ?? '';
  const selectedDateMs = dateMsOverride ?? existingExpense?.expenseDate ?? nowMs;
  const splitType: FinanceSplitType = splitTypeOverride ?? existingExpense?.splitType ?? 'equal';

  const defaultExcludedIds = existingExpense
    ? members
        .map((m) => m.userId)
        .filter((uid) => !existingExpense.splits.some((s) => s.userId === uid))
    : [];
  const excludedIds = excludedIdsOverride ?? defaultExcludedIds;

  const defaultCustomInputs: Record<string, string> = {};
  if (existingExpense) {
    for (const s of existingExpense.splits) {
      defaultCustomInputs[s.userId] = (s.shareCents / 100).toFixed(2);
    }
  }
  const customInputs = customInputsOverride ?? defaultCustomInputs;

  const defaultWeightInputs: Record<string, string> = {};
  if (existingExpense?.splitWeights) {
    for (const [uid, weight] of Object.entries(existingExpense.splitWeights)) {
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

  const splitResolution = resolveSplitState({
    splitType,
    amountCents,
    members,
    excludedIds,
    customInputs,
    weightInputs,
  });

  const canSubmit =
    !pending && title.trim().length > 0 && amountCents !== null && splitResolution.valid;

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
        // Incomplete percent sum — omit preview until valid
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
        note: note.trim() || undefined,
        expenseDate: selectedDateMs,
        splitType,
        participantIds: splitResolution.participantIds,
        customSplits: splitResolution.customSplits,
        weightedSplits: splitResolution.weightedSplits,
      };

      if (existingExpense) {
        await updateExpense({
          expenseId: existingExpense.id,
          ...sharedPayload,
        });
      } else {
        await createExpense({
          flatId: flat.id,
          ...sharedPayload,
        });
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not save expense.'));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPending(false);
    }
  }

  function handleDelete() {
    if (!existingExpense) return;
    Alert.alert(
      `Delete "${existingExpense.title}"?`,
      'Roommate balances will recalculate immediately.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setPending(true);
              try {
                await removeExpense({ expenseId: existingExpense.id });
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                router.back();
              } catch (err) {
                setError(extractConvexErrorMessage(err, 'Could not delete expense.'));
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
        title={isEditing ? 'Edit expense' : 'New expense'}
        canSave={canSubmit}
        saving={pending}
        saveLabel={isEditing ? 'Save expense' : 'Add expense'}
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
        {/* Hero Amount + Description Card */}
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
              placeholder="What was it for?"
              placeholderTextColor={colors.inkMuted}
              editable={!pending}
              style={{ paddingHorizontal: 0, paddingVertical: 2 }}
              className="text-[17px] font-medium text-ink"
            />
          </View>
        </Card>

        {/* Grouped Details Card (Apple Calendar–style) */}
        <Card padded={false} className="overflow-hidden">
          {/* Paid by Row */}
          <View className="h-13 flex-row items-center justify-between px-4">
            <View className="flex-row items-center gap-2.5">
              <Wallet size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">Paid by</Text>
            </View>
            <NativeMenuPicker
              title="Paid by"
              value={paidBy}
              options={paidByOptions}
              disabled={pending}
              onChange={(next) => setPaidByOverride(next as Id<'users'>)}
            />
          </View>

          {/* Split Row + Unified Roommate Checklist */}
          <View className="border-t border-border">
            <View className="h-13 flex-row items-center justify-between px-4">
              <View className="flex-row items-center gap-2.5">
                <Users size={16} color={colors.inkMuted} strokeWidth={2} />
                <Text className="text-[15px] font-medium text-ink">Split</Text>
              </View>
              <NativeMenuPicker
                title="Split"
                value={splitType}
                options={SPLIT_MENU_OPTIONS}
                disabled={pending}
                onChange={(next) => setSplitTypeOverride(next as FinanceSplitType)}
              />
            </View>

            <View className="bg-surface-muted/30">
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
                        className="w-24 rounded-lg bg-surface px-3 py-1.5 text-right text-sm font-semibold text-ink tabular-nums"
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
                        className="w-20 rounded-lg bg-surface px-3 py-1.5 text-right text-sm font-semibold text-ink tabular-nums"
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

          {/* Category Row */}
          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Tag size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">Category</Text>
            </View>
            <NativeMenuPicker
              title="Category"
              value={category ?? 'none'}
              options={CATEGORY_MENU_OPTIONS}
              disabled={pending}
              onChange={(next) => setCategoryOverride(next === 'none' ? null : next)}
            />
          </View>

          {/* Date Row */}
          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Calendar size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">Date</Text>
            </View>
            <NativeDatePicker
              value={new Date(selectedDateMs)}
              maxDate={new Date(nowMs)}
              disabled={pending}
              onChange={(date) => setDateMsOverride(date.getTime())}
            />
          </View>

          {/* Note Row */}
          <View className="h-13 flex-row items-center gap-2.5 border-t border-border px-4">
            <StickyNote size={16} color={colors.inkMuted} strokeWidth={2} />
            <TextInput
              value={note}
              onChangeText={setNoteOverride}
              placeholder="Add a note…"
              placeholderTextColor={colors.inkMuted}
              editable={!pending}
              style={{ paddingHorizontal: 0, paddingVertical: 2 }}
              className="flex-1 text-[15px] text-ink"
            />
          </View>
        </Card>

        {error ? (
          <View className="mt-2 rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        {canDelete ? (
          <Button
            label="Delete expense"
            icon={<Trash2 size={15} color={colors.danger} strokeWidth={2} />}
            variant="destructive-outline"
            size="sm"
            disabled={pending}
            onPress={handleDelete}
            className="mt-4 py-2.5"
          />
        ) : null}
      </KeyboardAwareScrollView>
    </SheetContainer>
  );
}
