import { useMutation, useQuery } from 'convex/react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowDownLeft, ArrowUpRight, Copy, ExternalLink } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Linking, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import {
  Button,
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
  buildPaypalMeUrl,
  evaluateAmountExpressionToCents,
  formatIbanShort,
  hasMathOperator,
} from '@/domain/finances/splits';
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

export default function SettleUpModal() {
  const colors = useThemeColors();
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const { showToast } = useToast();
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
  const paramFrom =
    typeof params.fromUserId === 'string' ? (params.fromUserId as Id<'users'>) : undefined;
  const paramTo =
    typeof params.toUserId === 'string' ? (params.toUserId as Id<'users'>) : undefined;

  const fromUserId = fromOverride ?? paramFrom ?? me.id;
  const fallbackRecipient = members.find((m) => m.userId !== fromUserId)?.userId;
  const toUserId = toOverride ?? paramTo ?? fallbackRecipient;
  const toMember = members.find((m) => m.userId === toUserId);

  const fromOptions: NativeMenuPickerOption[] = members.map((member) => ({
    value: member.userId,
    label: member.userId === me.id ? 'You' : (member.name ?? `@${member.username}`),
  }));

  const toOptions: NativeMenuPickerOption[] = members
    .filter((m) => m.userId !== fromUserId)
    .map((member) => ({
      value: member.userId,
      label: member.userId === me.id ? 'You' : (member.name ?? `@${member.username}`),
    }));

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
      showToast({
        message: `Recorded ${formatCents(amountCents, flat.currency)} payment`,
        tone: 'success',
      });
      router.back();
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not record settlement.'));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPending(false);
    }
  }

  return (
    <SheetContainer>
      <SheetHeader
        title={t('modals.recordPayment')}
        canSave={canSubmit}
        saving={pending}
        saveLabel={t('modals.recordPayment')}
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
        {/* Hero Amount Card */}
        <Card padded={false} className="overflow-hidden px-4 py-3.5">
          <View className="flex-row items-baseline gap-1.5">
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
                = {formatCents(amountCents, flat.currency, locale)}
              </Text>
            ) : null}
          </View>

          {Number.isInteger(initialAmountCents) &&
          initialAmountCents > 0 &&
          amountCents !== null &&
          amountCents < initialAmountCents ? (
            <Text className="mt-1.5 text-xs font-medium text-ink-muted tabular-nums">
              {t('finances.settleUpForm.partialPayment', {
                remaining: formatCents(initialAmountCents - amountCents, flat.currency, locale),
              })}
            </Text>
          ) : null}
        </Card>

        {/* Grouped From / To Card */}
        <Card padded={false} className="overflow-hidden">
          <View className="h-13 flex-row items-center justify-between px-4">
            <View className="flex-row items-center gap-2.5">
              <ArrowUpRight size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">
                {t('finances.settleUpForm.from')}
              </Text>
            </View>
            <NativeMenuPicker
              title={t('finances.settleUpForm.from')}
              value={fromUserId}
              options={fromOptions}
              disabled={pending}
              onChange={(next) => {
                const nextFrom = next as Id<'users'>;
                setFromOverride(nextFrom);
                if (toUserId === nextFrom) {
                  const other = members.find((m) => m.userId !== nextFrom)?.userId ?? null;
                  setToOverride(other);
                }
              }}
            />
          </View>

          {toUserId ? (
            <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
              <View className="flex-row items-center gap-2.5">
                <ArrowDownLeft size={16} color={colors.inkMuted} strokeWidth={2} />
                <Text className="text-[15px] font-medium text-ink">
                  {t('finances.settleUpForm.to')}
                </Text>
              </View>
              <NativeMenuPicker
                title={t('finances.settleUpForm.to')}
                value={toUserId}
                options={toOptions}
                disabled={pending}
                onChange={(next) => setToOverride(next as Id<'users'>)}
              />
            </View>
          ) : null}
        </Card>

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        {(toMember?.paypalHandle && amountCents !== null && amountCents > 0) || toMember?.iban ? (
          <View className="gap-2">
            {toMember?.paypalHandle && amountCents !== null && amountCents > 0 ? (
              <Button
                label={`PayPal.me/@${toMember.paypalHandle} (${formatCents(amountCents, flat.currency, locale)})`}
                icon={<ExternalLink size={15} color={colors.ink} strokeWidth={2} />}
                variant="secondary"
                size="sm"
                disabled={pending}
                onPress={() => {
                  if (toMember.paypalHandle && amountCents !== null) {
                    void Linking.openURL(
                      buildPaypalMeUrl(toMember.paypalHandle, amountCents, flat.currency),
                    );
                  }
                }}
                className="py-2.5"
              />
            ) : null}

            {toMember?.iban ? (
              <Button
                label={t('finances.settleUpForm.copyIban', {
                  short: formatIbanShort(toMember.iban),
                })}
                icon={<Copy size={15} color={colors.ink} strokeWidth={2} />}
                variant="secondary"
                size="sm"
                disabled={pending}
                onPress={() => {
                  if (toMember.iban) {
                    void Clipboard.setStringAsync(toMember.iban);
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    showToast({
                      message: t('finances.settleUpForm.ibanCopiedToast'),
                      tone: 'success',
                    });
                  }
                }}
                className="py-2.5"
              />
            ) : null}
          </View>
        ) : null}
      </KeyboardAwareScrollView>
    </SheetContainer>
  );
}
