import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Card, Chip, Input, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  EXPENSE_CATEGORIES,
  evaluateAmountExpressionToCents,
  formatDayOfMonth,
  hasMathOperator,
  type FinanceSplitType,
} from '@/domain/finances/splits';
import { formatCents } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { SplitEditor, resolveSplitState } from '@/features/finances/split-editor';
import { useThemeColors } from '@/lib/theme';

const DAY_PRESETS = [1, 5, 15, 28] as const;

export default function RecurringExpenseFormModal() {
  const colors = useThemeColors();
  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const createRecurring = useMutation(api.finances.createRecurringExpense);

  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [category, setCategory] = useState<string | undefined>('rent');
  const [dayText, setDayText] = useState('1');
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
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (myFlat === null || me === null) {
    return null;
  }

  const { flat, members } = myFlat;
  const paidBy = paidByOverride ?? me.id;
  const amountCents = evaluateAmountExpressionToCents(amountInput);
  const showMathPreview = hasMathOperator(amountInput) && amountCents !== null;
  const parsedDay = Number.parseInt(dayText, 10);
  const dayValid = Number.isInteger(parsedDay) && parsedDay >= 1 && parsedDay <= 28;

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
    !pending &&
    title.trim().length > 0 &&
    amountCents !== null &&
    dayValid &&
    splitResolution.valid;

  function toggleParticipant(userId: Id<'users'>) {
    setExcludedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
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
    <View className="flex-1 bg-canvas pb-safe">
      <KeyboardAwareScrollView
        bottomOffset={24}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}
      >
        <View className="flex-row items-center justify-between">
          <Text className="text-2xl font-bold tracking-tight text-ink">New recurring bill</Text>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={10}>
            <Text className="text-base font-medium text-ink-muted">Cancel</Text>
          </Pressable>
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Bill name</SectionLabel>
          <Input
            value={title}
            onChangeText={setTitle}
            placeholder="e.g. Monthly rent, WiFi, Electricity"
            editable={!pending}
            className="bg-surface"
          />
        </View>

        <View>
          <View className="mb-1.5 flex-row items-center justify-between px-1">
            <SectionLabel>Amount ({flat.currency})</SectionLabel>
            {showMathPreview && amountCents !== null ? (
              <Text className="text-xs font-semibold text-accent tabular-nums">
                = {formatCents(amountCents, flat.currency)}
              </Text>
            ) : null}
          </View>
          <Input
            value={amountInput}
            onChangeText={setAmountInput}
            placeholder="0.00"
            keyboardType="numbers-and-punctuation"
            editable={!pending}
            className="bg-surface py-3.5 text-3xl font-bold"
          />
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Category</SectionLabel>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View className="flex-row gap-2">
              {EXPENSE_CATEGORIES.map((item) => (
                <Chip
                  key={item.id}
                  label={item.label}
                  selected={category === item.id}
                  onPress={() => setCategory(category === item.id ? undefined : item.id)}
                />
              ))}
            </View>
          </ScrollView>
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Day of month (1–28)</SectionLabel>
          <View className="flex-row flex-wrap gap-2">
            {DAY_PRESETS.map((day) => (
              <Chip
                key={day}
                label={formatDayOfMonth(day)}
                selected={parsedDay === day}
                onPress={() => setDayText(String(day))}
              />
            ))}
          </View>
          <Input
            value={dayText}
            onChangeText={(text) => setDayText(text.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            placeholder="1–28"
            editable={!pending}
            className="mt-2.5 bg-surface py-2.5"
          />
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Paid by</SectionLabel>
          <View className="flex-row flex-wrap gap-2">
            {members.map((member) => (
              <Chip
                key={member.membershipId}
                label={member.userId === me.id ? 'You' : (member.name ?? `@${member.username}`)}
                selected={paidBy === member.userId}
                onPress={() => setPaidByOverride(member.userId)}
              />
            ))}
          </View>
        </View>

        <SplitEditor
          splitType={splitType}
          onChangeSplitType={setSplitType}
          amountCents={amountCents}
          currency={flat.currency}
          members={members}
          myUserId={me.id}
          excludedIds={excludedIds}
          onToggleParticipant={toggleParticipant}
          onSelectAllParticipants={() => setExcludedIds([])}
          customInputs={customInputs}
          onChangeCustomInput={(uid, val) => setCustomInputs((prev) => ({ ...prev, [uid]: val }))}
          weightInputs={effectiveWeights}
          onChangeWeightInput={(uid, val) => setWeightInputs((prev) => ({ ...prev, [uid]: val }))}
          disabled={pending}
        />

        <Card className="flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-[15px] font-medium text-ink">Log first entry today</Text>
            <Text className="mt-0.5 text-xs text-ink-muted">
              Add this month&apos;s bill right away in addition to scheduling future runs.
            </Text>
          </View>
          <Switch
            value={createFirstNow}
            disabled={pending}
            trackColor={{ false: colors.surfaceMuted, true: colors.accent }}
            onValueChange={setCreateFirstNow}
          />
        </Card>

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        <Button
          label="Create recurring bill"
          loading={pending}
          disabled={!canSubmit}
          onPress={() => void handleSubmit()}
        />
      </KeyboardAwareScrollView>
    </View>
  );
}
