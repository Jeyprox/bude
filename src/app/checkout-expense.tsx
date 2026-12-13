import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Chip, Input, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { evaluateAmountExpressionToCents, hasMathOperator } from '@/domain/finances/splits';
import { formatCents } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';

export default function CheckoutExpenseModal() {
  const myFlat = useQuery(api.flats.getMyFlat);
  const flatId = myFlat?.flat.id;
  const items = useQuery(api.shopping.listItems, flatId ? { flatId } : 'skip');
  const checkoutMutation = useMutation(api.shopping.checkoutCheckedToExpense);

  const checkedItems = useMemo(() => (items ?? []).filter((item) => item.isChecked), [items]);

  const defaultTitle = useMemo(() => {
    if (checkedItems.length === 1 && checkedItems[0]) {
      return checkedItems[0].name;
    }
    return checkedItems.length > 0 ? `Groceries (${checkedItems.length} items)` : 'Groceries';
  }, [checkedItems]);

  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [excludedIds, setExcludedIds] = useState<Id<'users'>[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (myFlat === undefined || items === undefined) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (myFlat === null) {
    return null;
  }

  const { flat, members } = myFlat;
  const title = titleOverride ?? defaultTitle;
  const selectedIds = members
    .map((m) => m.userId)
    .filter((userId) => !excludedIds.includes(userId));

  const amountCents = evaluateAmountExpressionToCents(amountInput);
  const showMathPreview = hasMathOperator(amountInput) && amountCents !== null;
  const canSubmit =
    !pending &&
    checkedItems.length > 0 &&
    title.trim().length > 0 &&
    amountCents !== null &&
    selectedIds.length > 0;

  const perPersonCents =
    amountCents !== null && selectedIds.length > 0
      ? Math.round(amountCents / selectedIds.length)
      : null;

  function toggleParticipant(userId: Id<'users'>) {
    setExcludedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  }

  async function handleCheckout() {
    if (!canSubmit || amountCents === null) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await checkoutMutation({
        flatId: flat.id,
        title: title.trim(),
        amountCents,
        participantIds: selectedIds,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not save expense.'));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPending(false);
    }
  }

  const itemSummary = checkedItems
    .map((item) => `${item.quantity ? `${item.quantity} ` : ''}${item.name}`)
    .join(', ');

  return (
    <View className="flex-1 bg-canvas pb-safe">
      <KeyboardAwareScrollView
        bottomOffset={24}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}
      >
        <View className="flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-2xl font-bold tracking-tight text-ink">Checkout to expense</Text>
            <Text className="mt-0.5 text-sm text-ink-muted">
              Logs the receipt and clears {checkedItems.length} checked{' '}
              {checkedItems.length === 1 ? 'item' : 'items'}.
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={10}>
            <Text className="text-base font-medium text-ink-muted">Cancel</Text>
          </Pressable>
        </View>

        {itemSummary.length > 0 ? (
          <Text className="px-1 text-xs leading-5 text-ink-muted" numberOfLines={3}>
            Items: {itemSummary}
          </Text>
        ) : null}

        <View>
          <View className="mb-1.5 flex-row items-center justify-between px-1">
            <SectionLabel>Total paid ({flat.currency})</SectionLabel>
            {showMathPreview && amountCents !== null ? (
              <Text className="text-xs font-semibold text-accent tabular-nums">
                = {formatCents(amountCents, flat.currency)}
              </Text>
            ) : null}
          </View>
          <Input
            value={amountInput}
            onChangeText={setAmountInput}
            placeholder="0.00 (or e.g. 42.30 - 6.50)"
            keyboardType="numbers-and-punctuation"
            autoFocus
            editable={!pending}
            className="bg-surface py-3.5 text-3xl font-bold"
          />
          {perPersonCents !== null ? (
            <Text className="mt-1.5 px-1 text-xs font-medium text-accent">
              Approx. {formatCents(perPersonCents, flat.currency)} per person ({selectedIds.length}{' '}
              {selectedIds.length === 1 ? 'person' : 'people'})
            </Text>
          ) : null}
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Expense title</SectionLabel>
          <Input
            value={title}
            onChangeText={setTitleOverride}
            placeholder="e.g. REWE run"
            editable={!pending}
            className="bg-surface"
          />
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Split equally between</SectionLabel>
          <View className="flex-row flex-wrap gap-2">
            {members.map((member) => (
              <Chip
                key={member.membershipId}
                label={member.name ?? `@${member.username}`}
                selected={selectedIds.includes(member.userId)}
                onPress={() => toggleParticipant(member.userId)}
              />
            ))}
          </View>
        </View>

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        <Button
          label="Save expense & clear checked"
          loading={pending}
          disabled={!canSubmit}
          onPress={() => void handleCheckout()}
        />
      </KeyboardAwareScrollView>
    </View>
  );
}
