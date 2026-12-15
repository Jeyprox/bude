import { useAction, useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Check, ChevronDown, Receipt, ShoppingBag, Users } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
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
import { evaluateAmountExpressionToCents, hasMathOperator } from '@/domain/finances/splits';
import { formatCents } from '@/domain/shopping/offline';
import {
  computeLineTotalCents,
  formatCentsForInput,
  parseQuantityMultiplier,
} from '@/domain/shopping/pricing';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

const CURRENCY_MENU_OPTIONS: readonly NativeMenuPickerOption[] = [
  { value: 'EUR', label: 'EUR (€)' },
  { value: 'CHF', label: 'CHF' },
  { value: 'USD', label: 'USD ($)' },
  { value: 'GBP', label: 'GBP (£)' },
  { value: 'PLN', label: 'PLN' },
  { value: 'CZK', label: 'CZK' },
  { value: 'DKK', label: 'DKK' },
  { value: 'SEK', label: 'SEK' },
  { value: 'NOK', label: 'NOK' },
  { value: 'JPY', label: 'JPY (¥)' },
];

export default function CheckoutExpenseModal() {
  const colors = useThemeColors();
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const { showToast } = useToast();
  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const flatId = myFlat?.flat.id;
  const items = useQuery(api.shopping.listItems, flatId ? { flatId } : 'skip');
  const checkoutMutation = useMutation(api.shopping.checkoutCheckedToExpense);
  const getExchangeRate = useAction(api.currency.getExchangeRate);

  const checkedItems = useMemo(() => (items ?? []).filter((item) => item.isChecked), [items]);

  const defaultTitle = useMemo(() => {
    if (checkedItems.length === 1 && checkedItems[0]) {
      return checkedItems[0].name;
    }
    if (checkedItems.length > 0) {
      const stores = new Set(
        checkedItems.map((item) => item.store?.trim()).filter((s): s is string => Boolean(s)),
      );
      if (stores.size === 1 && checkedItems.every((item) => Boolean(item.store?.trim()))) {
        const [onlyStore] = Array.from(stores);
        return `${onlyStore} (${checkedItems.length})`;
      }
      return t('shopping.checkout.defaultTitleCount', { count: checkedItems.length });
    }
    return t('shopping.checkout.defaultTitle');
  }, [checkedItems, t]);

  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [amountManuallyEdited, setAmountManuallyEdited] = useState(false);
  const [itemPricesExpanded, setItemPricesExpanded] = useState(false);
  const [itemPriceInputs, setItemPriceInputs] = useState<Record<string, string>>({});
  const [currencyOverride, setCurrencyOverride] = useState<string | null>(null);
  const [exchangeRateState, setExchangeRateState] = useState<{
    pair: string;
    rate: number;
    error?: string;
  } | null>(null);
  const [excludedIds, setExcludedIds] = useState<Id<'users'>[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flatCurrency = myFlat?.flat.currency ?? 'EUR';
  const inputCurrency = currencyOverride ?? flatCurrency;
  const currencyPair = `${inputCurrency}->${flatCurrency}`;

  useEffect(() => {
    if (inputCurrency === flatCurrency) {
      return;
    }
    let cancelled = false;
    void getExchangeRate({ fromCurrency: inputCurrency, toCurrency: flatCurrency })
      .then((res) => {
        if (!cancelled) {
          setExchangeRateState({ pair: currencyPair, rate: res.rate });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setExchangeRateState({
            pair: currencyPair,
            rate: 1,
            error: extractConvexErrorMessage(err, 'Rate unavailable'),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currencyPair, flatCurrency, getExchangeRate, inputCurrency]);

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

  const isForeignCurrency = inputCurrency !== flat.currency;
  const activeExchangeRate = !isForeignCurrency
    ? 1
    : exchangeRateState?.pair === currencyPair
      ? exchangeRateState.rate
      : 1;
  const rateLoading = isForeignCurrency && exchangeRateState?.pair !== currencyPair;
  const rateError =
    isForeignCurrency && exchangeRateState?.pair === currencyPair
      ? exchangeRateState.error
      : undefined;

  const rawEnteredCents = evaluateAmountExpressionToCents(amountInput);
  const showMathPreview = hasMathOperator(amountInput) && rawEnteredCents !== null;
  const amountCents =
    rawEnteredCents === null
      ? null
      : isForeignCurrency
        ? Math.max(1, Math.round(rawEnteredCents * activeExchangeRate))
        : rawEnteredCents;

  const canSubmit =
    !pending &&
    !rateLoading &&
    !rateError &&
    checkedItems.length > 0 &&
    title.trim().length > 0 &&
    amountCents !== null &&
    selectedIds.length > 0;

  const perPersonCents =
    amountCents !== null && selectedIds.length > 0
      ? Math.round(amountCents / selectedIds.length)
      : null;

  function getItemInputText(item: (typeof checkedItems)[number]): string {
    if (Object.prototype.hasOwnProperty.call(itemPriceInputs, item.id)) {
      return itemPriceInputs[item.id] ?? '';
    }
    if (item.priceConfirmed && item.unitPriceCents) {
      return formatCentsForInput(item.unitPriceCents);
    }
    return '';
  }

  function handleItemPriceChange(itemId: string, text: string) {
    const nextInputs = { ...itemPriceInputs, [itemId]: text };
    setItemPriceInputs(nextInputs);

    if (!amountManuallyEdited) {
      let sum = 0;
      let anyPrice = false;
      for (const item of checkedItems) {
        const raw = Object.prototype.hasOwnProperty.call(nextInputs, item.id)
          ? (nextInputs[item.id] ?? '')
          : item.priceConfirmed && item.unitPriceCents
            ? formatCentsForInput(item.unitPriceCents)
            : '';
        const parsed = evaluateAmountExpressionToCents(raw);
        if (parsed !== null && parsed > 0) {
          sum += computeLineTotalCents(parsed, item.quantity);
          anyPrice = true;
        } else if (item.unitPriceCents && item.unitPriceCents > 0) {
          sum += computeLineTotalCents(item.unitPriceCents, item.quantity);
          anyPrice = true;
        }
      }
      if (anyPrice && sum > 0) {
        setAmountInput(formatCentsForInput(sum));
      }
    }
  }

  const itemizedSummary = useMemo(() => {
    let sumCents = 0;
    let confirmedCount = 0;
    let estimatedCount = 0;
    for (const item of checkedItems) {
      const raw = Object.prototype.hasOwnProperty.call(itemPriceInputs, item.id)
        ? (itemPriceInputs[item.id] ?? '')
        : item.priceConfirmed && item.unitPriceCents
          ? formatCentsForInput(item.unitPriceCents)
          : '';
      const parsed = evaluateAmountExpressionToCents(raw);
      if (parsed !== null && parsed > 0) {
        sumCents += computeLineTotalCents(parsed, item.quantity);
        confirmedCount += 1;
      } else if (item.unitPriceCents && item.unitPriceCents > 0) {
        sumCents += computeLineTotalCents(item.unitPriceCents, item.quantity);
        estimatedCount += 1;
      }
    }
    return { sumCents, confirmedCount, estimatedCount };
  }, [checkedItems, itemPriceInputs]);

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
      const confirmedItemPrices: {
        itemId: Id<'shoppingItems'>;
        unitPriceCents: number;
        store?: string;
      }[] = [];

      for (const item of checkedItems) {
        const hasOverride = Object.prototype.hasOwnProperty.call(itemPriceInputs, item.id);
        const raw = hasOverride
          ? (itemPriceInputs[item.id] ?? '')
          : item.priceConfirmed && item.unitPriceCents
            ? formatCentsForInput(item.unitPriceCents)
            : '';
        const parsed = evaluateAmountExpressionToCents(raw);
        if (parsed !== null && parsed > 0) {
          const baseCents = isForeignCurrency
            ? Math.max(1, Math.round(parsed * activeExchangeRate))
            : parsed;
          confirmedItemPrices.push({
            itemId: item.id,
            unitPriceCents: baseCents,
            store: item.store,
          });
        }
      }

      await checkoutMutation({
        flatId: flat.id,
        title: title.trim(),
        amountCents,
        originalAmountCents: isForeignCurrency ? (rawEnteredCents ?? undefined) : undefined,
        originalCurrency: isForeignCurrency ? inputCurrency : undefined,
        exchangeRate: isForeignCurrency ? activeExchangeRate : undefined,
        participantIds: selectedIds,
        itemPrices: confirmedItemPrices.length > 0 ? confirmedItemPrices : undefined,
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
        title={t('modals.checkoutToExpense')}
        canSave={canSubmit}
        saving={pending}
        saveLabel={t('common.save')}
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
        {/* Hero Amount + Currency + Title Card */}
        <Card padded={false} className="overflow-hidden">
          <View className="px-4 pt-3.5 pb-2.5">
            <View className="flex-row items-center justify-between gap-2">
              <TextInput
                value={amountInput}
                onChangeText={(text) => {
                  setAmountInput(text);
                  setAmountManuallyEdited(text.trim().length > 0);
                }}
                placeholder="0.00"
                placeholderTextColor={colors.inkMuted}
                keyboardType="numbers-and-punctuation"
                autoFocus
                editable={!pending}
                style={{ paddingHorizontal: 0, paddingVertical: 2 }}
                className="flex-1 text-[38px] font-bold tracking-tight text-ink tabular-nums"
              />
              <NativeMenuPicker
                title={t('onboarding.currency')}
                value={inputCurrency}
                options={CURRENCY_MENU_OPTIONS}
                disabled={pending}
                onChange={setCurrencyOverride}
              />
            </View>

            {showMathPreview && rawEnteredCents !== null ? (
              <Text className="mt-0.5 text-xs font-semibold text-accent tabular-nums">
                = {formatCents(rawEnteredCents, inputCurrency, locale)}
              </Text>
            ) : null}

            {isForeignCurrency ? (
              <View className="mt-1 flex-row items-center gap-2">
                {rateLoading ? (
                  <ActivityIndicator size="small" />
                ) : rateError ? (
                  <Text className="text-xs font-medium text-danger">{rateError}</Text>
                ) : amountCents !== null ? (
                  <Text className="text-xs font-medium text-ink-muted tabular-nums">
                    ≈ {formatCents(amountCents, flat.currency, locale)} (
                    {activeExchangeRate.toFixed(3)})
                  </Text>
                ) : (
                  <Text className="text-xs text-ink-muted tabular-nums">
                    1 {inputCurrency} ≈ {activeExchangeRate.toFixed(3)} {flat.currency}
                  </Text>
                )}
              </View>
            ) : null}
          </View>

          <View className="border-t border-border px-4 py-3">
            <TextInput
              value={title}
              onChangeText={setTitleOverride}
              placeholder={t('shopping.checkout.titlePlaceholder')}
              placeholderTextColor={colors.inkMuted}
              editable={!pending}
              style={{ paddingHorizontal: 0, paddingVertical: 2 }}
              className="text-[17px] font-medium text-ink"
            />
            {itemSummary.length > 0 ? (
              <View className="mt-1.5 flex-row items-center gap-1.5">
                <ShoppingBag size={12} color={colors.inkMuted} strokeWidth={2} />
                <Text className="flex-1 text-xs text-ink-muted" numberOfLines={1}>
                  {t('shopping.checkout.clearsSummary', {
                    count: checkedItems.length,
                    items: itemSummary,
                  })}
                </Text>
              </View>
            ) : null}
          </View>
        </Card>

        {/* Optional Itemized Prices Card */}
        {checkedItems.length > 0 ? (
          <Card padded={false} className="overflow-hidden">
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                void Haptics.selectionAsync();
                setItemPricesExpanded((prev) => !prev);
              }}
              className="h-13 flex-row items-center justify-between px-4 active:bg-surface-muted/40"
            >
              <View className="flex-row items-center gap-2.5">
                <Receipt size={16} color={colors.inkMuted} strokeWidth={2} />
                <Text className="text-[15px] font-medium text-ink">Item prices</Text>
                <Text className="text-xs text-ink-muted">optional</Text>
              </View>
              <View className="flex-row items-center gap-2">
                {itemizedSummary.sumCents > 0 ? (
                  <Text className="text-xs font-semibold text-ink-muted tabular-nums">
                    {itemizedSummary.estimatedCount > 0 ? '~' : ''}
                    {formatCents(itemizedSummary.sumCents, inputCurrency, locale)}
                  </Text>
                ) : null}
                <ChevronDown
                  size={16}
                  color={colors.inkMuted}
                  style={{ transform: [{ rotate: itemPricesExpanded ? '180deg' : '0deg' }] }}
                />
              </View>
            </Pressable>

            {itemPricesExpanded ? (
              <View className="bg-surface-muted/30">
                {itemizedSummary.sumCents > 0 &&
                amountManuallyEdited &&
                rawEnteredCents !== itemizedSummary.sumCents ? (
                  <View className="flex-row items-center justify-between border-t border-border/60 px-4 py-2">
                    <Text className="text-xs text-ink-muted">
                      Item sum:{' '}
                      {formatCents(itemizedSummary.sumCents, inputCurrency, locale)}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setAmountInput(formatCentsForInput(itemizedSummary.sumCents));
                        setAmountManuallyEdited(false);
                      }}
                      className="rounded-full bg-accent-soft px-2.5 py-1 active:opacity-70"
                    >
                      <Text className="text-xs font-semibold text-accent">Use sum</Text>
                    </Pressable>
                  </View>
                ) : null}

                {checkedItems.map((item) => {
                  const multiplier = parseQuantityMultiplier(item.quantity);
                  const placeholder = item.unitPriceCents
                    ? `~${formatCentsForInput(item.unitPriceCents)}`
                    : '0.00';

                  return (
                    <View
                      key={item.id}
                      className="flex-row items-center justify-between gap-3 border-t border-border/60 px-4 py-2.5"
                    >
                      <View className="min-w-0 flex-1">
                        <Text className="text-[14px] font-medium text-ink" numberOfLines={1}>
                          {item.name}
                        </Text>
                        {item.quantity || item.store ? (
                          <Text className="text-xs text-ink-muted" numberOfLines={1}>
                            {[
                              item.quantity ? (multiplier > 1 ? `${multiplier}×` : item.quantity) : null,
                              item.store,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        ) : null}
                      </View>
                      <View className="w-24 flex-row items-center rounded-lg border border-border bg-surface px-2.5 py-1.5">
                        <TextInput
                          value={getItemInputText(item)}
                          onChangeText={(text) => handleItemPriceChange(item.id, text)}
                          placeholder={placeholder}
                          placeholderTextColor={colors.inkMuted}
                          keyboardType="decimal-pad"
                          editable={!pending}
                          className="flex-1 text-right text-sm font-medium text-ink tabular-nums"
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </Card>
        ) : null}

        {/* Split Equally Checklist Card */}
        <Card padded={false} className="overflow-hidden">
          <View className="h-13 flex-row items-center justify-between px-4">
            <View className="flex-row items-center gap-2.5">
              <Users size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">
                {t('finances.form.splitEqually')}
              </Text>
            </View>
            <Text className="text-xs font-medium text-ink-muted tabular-nums">
              {selectedIds.length} / {members.length}
            </Text>
          </View>

          <View className="bg-surface-muted/30">
            {members.map((member) => {
              const included = selectedIds.includes(member.userId);
              const displayName =
                member.userId === me.id ? t('common.you') : (member.name ?? `@${member.username}`);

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
