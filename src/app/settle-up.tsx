import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { ExternalLink } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Chip, Input, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  buildPaypalMeUrl,
  evaluateAmountExpressionToCents,
  hasMathOperator,
} from '@/domain/finances/splits';
import { formatCents } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

export default function SettleUpModal() {
  const colors = useThemeColors();
  const params = useLocalSearchParams<{
    fromUserId?: string;
    toUserId?: string;
    amountCents?: string;
  }>();

  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const recordSettlement = useMutation(api.finances.recordSettlement);

  const initialAmountCents =
    typeof params.amountCents === 'string' ? Number.parseInt(params.amountCents, 10) : Number.NaN;

  const [fromOverride, setFromOverride] = useState<Id<'users'> | null>(null);
  const [toOverride, setToOverride] = useState<Id<'users'> | null>(null);
  const [amountInput, setAmountInput] = useState(
    Number.isInteger(initialAmountCents) && initialAmountCents > 0
      ? (initialAmountCents / 100).toFixed(2)
      : '',
  );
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
  const paramFrom =
    typeof params.fromUserId === 'string' ? (params.fromUserId as Id<'users'>) : undefined;
  const paramTo =
    typeof params.toUserId === 'string' ? (params.toUserId as Id<'users'>) : undefined;

  const fromUserId = fromOverride ?? paramFrom ?? me.id;
  const fallbackRecipient = members.find((m) => m.userId !== fromUserId)?.userId;
  const toUserId = toOverride ?? paramTo ?? fallbackRecipient;
  const toMember = members.find((m) => m.userId === toUserId);

  const amountCents = evaluateAmountExpressionToCents(amountInput);
  const showMathPreview = hasMathOperator(amountInput) && amountCents !== null;
  const canSubmit =
    !pending &&
    fromUserId !== undefined &&
    toUserId !== undefined &&
    fromUserId !== toUserId &&
    amountCents !== null &&
    amountCents > 0;

  async function handleSubmit() {
    if (!canSubmit || !toUserId || amountCents === null) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await recordSettlement({
        flatId: flat.id,
        fromUserId,
        toUserId,
        amountCents,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not record settlement.'));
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
          <View className="flex-1 pr-3">
            <Text className="text-2xl font-bold tracking-tight text-ink">Record payment</Text>
            <Text className="mt-0.5 text-sm text-ink-muted">
              Settle the full balance or enter a partial payback.
            </Text>
          </View>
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
            onChangeText={setAmountInput}
            placeholder="0.00 (or e.g. 24.50 - 4)"
            keyboardType="numbers-and-punctuation"
            autoFocus
            editable={!pending}
            className="bg-surface py-3.5 text-3xl font-bold"
          />
          {Number.isInteger(initialAmountCents) &&
          initialAmountCents > 0 &&
          amountCents !== null &&
          amountCents < initialAmountCents ? (
            <Text className="mt-1.5 px-1 text-xs font-medium text-ink-muted">
              Partial payment ({formatCents(initialAmountCents - amountCents, flat.currency)} will
              remain)
            </Text>
          ) : null}
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Who paid?</SectionLabel>
          <View className="flex-row flex-wrap gap-2">
            {members.map((member) => (
              <Chip
                key={member.membershipId}
                label={member.userId === me.id ? 'You' : (member.name ?? `@${member.username}`)}
                selected={fromUserId === member.userId}
                onPress={() => {
                  setFromOverride(member.userId);
                  if (toUserId === member.userId) {
                    const other = members.find((m) => m.userId !== member.userId)?.userId ?? null;
                    setToOverride(other);
                  }
                }}
              />
            ))}
          </View>
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Paid to</SectionLabel>
          <View className="flex-row flex-wrap gap-2">
            {members
              .filter((m) => m.userId !== fromUserId)
              .map((member) => (
                <Chip
                  key={member.membershipId}
                  label={member.userId === me.id ? 'You' : (member.name ?? `@${member.username}`)}
                  selected={toUserId === member.userId}
                  onPress={() => setToOverride(member.userId)}
                />
              ))}
          </View>
        </View>

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        <View className="gap-2.5">
          {toMember?.paypalHandle && amountCents !== null && amountCents > 0 ? (
            <Button
              label={`Open PayPal.me/@${toMember.paypalHandle} (${formatCents(amountCents, flat.currency)})`}
              icon={<ExternalLink size={16} color={colors.ink} strokeWidth={2} />}
              variant="secondary"
              disabled={pending}
              onPress={() => {
                if (toMember.paypalHandle && amountCents !== null) {
                  void Linking.openURL(
                    buildPaypalMeUrl(toMember.paypalHandle, amountCents, flat.currency),
                  );
                }
              }}
            />
          ) : null}
          <Button
            label="Record payment"
            loading={pending}
            disabled={!canSubmit}
            onPress={() => void handleSubmit()}
          />
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
