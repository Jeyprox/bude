import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Check, ShoppingBag, Users } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Avatar, Card, SheetContainer, SheetHeader, useToast } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { evaluateAmountExpressionToCents, hasMathOperator } from '@/domain/finances/splits';
import { formatCents } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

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

export default function CheckoutExpenseModal() {
  const colors = useThemeColors();
  const { showToast } = useToast();
  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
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

  if (myFlat === undefined || items === undefined || me === undefined) {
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
    void Haptics.selectionAsync();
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
      showToast({
        message: `Logged ${formatCents(amountCents, flat.currency)} & cleared cart`,
        tone: 'success',
      });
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
    <SheetContainer>
      <SheetHeader
        title="Checkout"
        canSave={canSubmit}
        saving={pending}
        saveLabel="Save expense and clear checked"
        onSave={() => void handleCheckout()}
      />

      <KeyboardAwareScrollView
        className="flex-1"
        bottomOffset={24}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 16 }}
      >
        {/* Hero Amount + Title Card */}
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
              onChangeText={setTitleOverride}
              placeholder="e.g. REWE run"
              placeholderTextColor={colors.inkMuted}
              editable={!pending}
              style={{ paddingHorizontal: 0, paddingVertical: 2 }}
              className="text-[17px] font-medium text-ink"
            />
            {itemSummary.length > 0 ? (
              <View className="mt-1.5 flex-row items-center gap-1.5">
                <ShoppingBag size={12} color={colors.inkMuted} strokeWidth={2} />
                <Text className="flex-1 text-xs text-ink-muted" numberOfLines={1}>
                  Clears {checkedItems.length}: {itemSummary}
                </Text>
              </View>
            ) : null}
          </View>
        </Card>

        {/* Split Equally Checklist Card */}
        <Card padded={false} className="overflow-hidden">
          <View className="h-13 flex-row items-center justify-between px-4">
            <View className="flex-row items-center gap-2.5">
              <Users size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">Split equally</Text>
            </View>
            <Text className="text-xs font-medium text-ink-muted tabular-nums">
              {selectedIds.length} of {members.length}
            </Text>
          </View>

          <View className="bg-surface-muted/30">
            {members.map((member) => {
              const included = selectedIds.includes(member.userId);
              const displayName =
                member.userId === me.id ? 'You' : (member.name ?? `@${member.username}`);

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
            })}

            {selectedIds.length === 0 ? (
              <Text className="border-t border-border/60 py-2 pr-4 pl-10 text-xs font-medium text-danger">
                Select at least one person to split with.
              </Text>
            ) : null}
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
