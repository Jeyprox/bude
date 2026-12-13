import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Calendar, Check, Clock, Tag, Users, Wallet } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Switch, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import {
  Avatar,
  Card,
  NativeMenuPicker,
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

const DAY_MENU_OPTIONS: readonly NativeMenuPickerOption[] = Array.from({ length: 28 }, (_, i) => ({
  value: String(i + 1),
  label: `${formatDayOfMonth(i + 1)} of month`,
}));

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
  const { showToast } = useToast();
  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const flatId = myFlat?.flat.id;
  const overview = useQuery(api.finances.getOverview, flatId ? { flatId } : 'skip');
  const createRecurring = useMutation(api.finances.createRecurringExpense);

  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [category, setCategory] = useState<string | undefined>('rent');
  const [dayValue, setDayValue] = useState('1');
  const [paidByOverride, setPaidByOverride] = useState<Id<'users'> | null>(null);
  const [splitType, setSplitType] = useState<FinanceSplitType>('equal');
  const [excludedIds, setExcludedIds] = useState<Id<'users'>[]>([]);
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});
  const [weightInputs, setWeightInputs] = useState<Record<string, string>>({});
  const [createFirstNow, setCreateFirstNow] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (myFlat === undefined || me === undefined) {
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
  const splitPresets = overview?.splitPresets ?? [];
  const paidBy = paidByOverride ?? me.id;
  const amountCents = evaluateAmountExpressionToCents(amountInput);
  const showMathPreview = hasMathOperator(amountInput) && amountCents !== null;
  const parsedDay = Number.parseInt(dayValue, 10);

  const effectiveWeights: Record<string, string> = {};
  for (const m of members) {
    effectiveWeights[m.userId] = weightInputs[m.userId] ?? (splitType === 'shares' ? '1' : '');
  }

  const splitResolution = resolveSplitState({
    splitType,
    amountCents,
    members,
    excludedIds,
    customInputs,
    weightInputs: effectiveWeights,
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
    weight: parseNumericWeight(effectiveWeights[m.userId] ?? ''),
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
    setExcludedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  }

  function applyPreset(preset: (typeof splitPresets)[number]) {
    void Haptics.selectionAsync();
    setSplitType(preset.splitType);
    const nextWeights: Record<string, string> = {};
    for (const m of members) {
      const w = preset.weights[m.userId];
      nextWeights[m.userId] = w !== undefined ? String(w) : '0';
    }
    setWeightInputs(nextWeights);
    showToast({ message: `Applied "${preset.name}"`, tone: 'neutral' });
  }

  async function handleSubmit() {
    if (!canSubmit || amountCents === null) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await createRecurring({
        flatId: flat.id,
        title: title.trim(),
        amountCents,
        paidBy,
        category,
        splitType,
        participantIds: splitResolution.participantIds,
        customSplits: splitResolution.customSplits,
        weightedSplits: splitResolution.weightedSplits,
        dayOfMonth: parsedDay,
        createFirstNow,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not create recurring bill.'));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPending(false);
    }
  }

  return (
    <SheetContainer>
      <SheetHeader
        title="New recurring bill"
        canSave={canSubmit}
        saving={pending}
        saveLabel="Create recurring bill"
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
              onChangeText={setAmountInput}
              placeholder="0.00"
              placeholderTextColor={colors.inkMuted}
              keyboardType="numbers-and-punctuation"
              autoFocus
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
              onChangeText={setTitle}
              placeholder="Bill name (e.g. Monthly rent, Wi-Fi)"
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

          {/* Split + Presets + Unified Checklist */}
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
                onChange={(next) => setSplitType(next as FinanceSplitType)}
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
                          setCustomInputs((prev) => ({ ...prev, [member.userId]: value }))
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
                        value={effectiveWeights[member.userId] ?? ''}
                        onChangeText={(value) =>
                          setWeightInputs((prev) => ({ ...prev, [member.userId]: value }))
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

          {/* Day of month */}
          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Calendar size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">Every month</Text>
            </View>
            <NativeMenuPicker
              title="Day of month"
              value={dayValue}
              options={DAY_MENU_OPTIONS}
              disabled={pending}
              onChange={setDayValue}
            />
          </View>

          {/* Category */}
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
              onChange={(next) => setCategory(next === 'none' ? undefined : next)}
            />
          </View>

          {/* Log first entry today */}
          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Clock size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">Log first entry today</Text>
            </View>
            <Switch
              value={createFirstNow}
              disabled={pending}
              trackColor={{ false: colors.surfaceMuted, true: colors.accent }}
              thumbColor="#ffffff"
              onValueChange={setCreateFirstNow}
            />
          </View>
        </Card>

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}
      </KeyboardAwareScrollView>
    </SheetContainer>
  );
}
