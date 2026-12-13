import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Chip, Input, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  EXPENSE_CATEGORIES,
  evaluateAmountExpressionToCents,
  formatIsoDateInput,
  hasMathOperator,
  parseIsoDateInput,
  type FinanceSplitType,
} from '@/domain/finances/splits';
import { formatCents } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { SplitEditor, resolveSplitState } from '@/features/finances/split-editor';
import { useThemeColors } from '@/lib/theme';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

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
  const [dateInputOverride, setDateInputOverride] = useState<string | null>(null);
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
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (myFlat === null || me === null) {
    return null;
  }

  const { flat, members, myMembership } = myFlat;
  const isEditing = Boolean(existingExpense);
  const canDelete =
    existingExpense !== undefined &&
    (existingExpense.paidBy === me.id || myMembership.role === 'admin');

  const title = titleOverride ?? existingExpense?.title ?? '';
  const amountInput =
    amountOverride ?? (existingExpense ? (existingExpense.amountCents / 100).toFixed(2) : '');
  const paidBy = paidByOverride ?? existingExpense?.paidBy ?? me.id;
  const category =
    categoryOverride === undefined ? existingExpense?.category : (categoryOverride ?? undefined);
  const note = noteOverride ?? existingExpense?.note ?? '';
  const dateInput = dateInputOverride ?? formatIsoDateInput(existingExpense?.expenseDate ?? nowMs);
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
  const parsedDateMs = parseIsoDateInput(dateInput);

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
    parsedDateMs !== null &&
    splitResolution.valid;

  const todayIso = formatIsoDateInput(nowMs);
  const yesterdayIso = formatIsoDateInput(nowMs - MS_PER_DAY);

  function toggleParticipant(userId: Id<'users'>) {
    setExcludedIdsOverride(
      excludedIds.includes(userId)
        ? excludedIds.filter((id) => id !== userId)
        : [...excludedIds, userId],
    );
  }

  async function handleSubmit() {
    if (!canSubmit || amountCents === null || parsedDateMs === null) {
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
        expenseDate: parsedDateMs,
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
    <View className="flex-1 bg-canvas pb-safe">
      <KeyboardAwareScrollView
        bottomOffset={24}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}
      >
        <View className="flex-row items-center justify-between">
          <Text className="text-2xl font-bold tracking-tight text-ink">
            {isEditing ? 'Edit expense' : 'New expense'}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={10}>
            <Text className="text-base font-medium text-ink-muted">Cancel</Text>
          </Pressable>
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
            onChangeText={setAmountOverride}
            placeholder="0.00 (or e.g. 42.30 - 6.50)"
            keyboardType="numbers-and-punctuation"
            autoFocus={!isEditing}
            editable={!pending}
            className="bg-surface py-3.5 text-3xl font-bold"
          />
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Description</SectionLabel>
          <Input
            value={title}
            onChangeText={setTitleOverride}
            placeholder="e.g. REWE groceries, Electricity"
            editable={!pending}
            className="bg-surface"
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
                  onPress={() => setCategoryOverride(category === item.id ? null : item.id)}
                />
              ))}
            </View>
          </ScrollView>
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Date</SectionLabel>
          <View className="flex-row items-center gap-2">
            <Chip
              label="Today"
              selected={dateInput === todayIso}
              onPress={() => setDateInputOverride(todayIso)}
            />
            <Chip
              label="Yesterday"
              selected={dateInput === yesterdayIso}
              onPress={() => setDateInputOverride(yesterdayIso)}
            />
            <Input
              value={dateInput}
              onChangeText={setDateInputOverride}
              placeholder="YYYY-MM-DD"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!pending}
              className="flex-1 bg-surface py-2 text-sm"
            />
          </View>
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
          onChangeSplitType={setSplitTypeOverride}
          amountCents={amountCents}
          currency={flat.currency}
          members={members}
          myUserId={me.id}
          excludedIds={excludedIds}
          onToggleParticipant={toggleParticipant}
          onSelectAllParticipants={() => setExcludedIdsOverride([])}
          customInputs={customInputs}
          onChangeCustomInput={(uid, val) =>
            setCustomInputsOverride({ ...customInputs, [uid]: val })
          }
          weightInputs={weightInputs}
          onChangeWeightInput={(uid, val) =>
            setWeightInputsOverride({ ...weightInputs, [uid]: val })
          }
          disabled={pending}
        />

        <View>
          <SectionLabel className="mb-1.5 px-1">Note (optional)</SectionLabel>
          <Input
            value={note}
            onChangeText={setNoteOverride}
            placeholder="Receipt details, store, etc."
            editable={!pending}
            className="bg-surface"
          />
        </View>

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        <View className="gap-2.5">
          <Button
            label={isEditing ? 'Save changes' : 'Save expense'}
            loading={pending}
            disabled={!canSubmit}
            onPress={() => void handleSubmit()}
          />

          {canDelete ? (
            <Button
              label="Delete expense"
              icon={<Trash2 size={17} color={colors.danger} strokeWidth={2} />}
              variant="danger"
              disabled={pending}
              onPress={handleDelete}
            />
          ) : null}
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
