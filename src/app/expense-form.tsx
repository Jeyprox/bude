import { useAction, useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import {
  BookmarkPlus,
  Calendar,
  Camera,
  Check,
  StickyNote,
  Tag,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import {
  Avatar,
  Button,
  Card,
  NativeDatePicker,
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
  hasMathOperator,
  inferExpenseCategory,
  splitByPercentCents,
  splitBySharesCents,
  type FinanceSplitType,
} from '@/domain/finances/splits';
import { formatCents, parseCurrencyAmountToCents } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { pickReceiptImage, uploadReceiptToConvex } from '@/features/finances/receipt-picker';
import { parseNumericWeight, resolveSplitState } from '@/features/finances/split-editor';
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

export default function ExpenseFormModal() {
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
  const params = useLocalSearchParams<{ expenseId?: string }>();
  const expenseId =
    typeof params.expenseId === 'string' ? (params.expenseId as Id<'expenses'>) : undefined;

  const myFlat = useQuery(api.flats.getMyFlat);
  const me = useQuery(api.users.me);
  const flatId = myFlat?.flat.id;
  const overview = useQuery(api.finances.getOverview, flatId ? { flatId } : 'skip');

  const createExpense = useMutation(api.finances.createExpense);
  const updateExpense = useMutation(api.finances.updateExpense);
  const removeExpense = useMutation(api.finances.removeExpense);
  const generateReceiptUploadUrl = useMutation(api.finances.generateReceiptUploadUrl);
  const saveSplitPreset = useMutation(api.finances.saveSplitPreset);
  const deleteSplitPreset = useMutation(api.finances.deleteSplitPreset);
  const getExchangeRate = useAction(api.currency.getExchangeRate);

  const existingExpense = expenseId
    ? overview?.expenses.find((e) => e.id === expenseId)
    : undefined;

  const [nowMs] = useState(() => Date.now());
  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [amountOverride, setAmountOverride] = useState<string | null>(null);
  const [currencyOverride, setCurrencyOverride] = useState<string | null>(null);
  const [exchangeRateState, setExchangeRateState] = useState<{
    pair: string;
    rate: number;
    error?: string;
  } | null>(null);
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
  const [presetNameInput, setPresetNameInput] = useState<string | null>(null);
  const [receiptStorageOverride, setReceiptStorageOverride] = useState<
    Id<'_storage'> | null | undefined
  >(undefined);
  const [localReceiptUri, setLocalReceiptUri] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [receiptLightboxOpen, setReceiptLightboxOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flatCurrency = myFlat?.flat.currency ?? 'EUR';
  const inputCurrency = currencyOverride ?? existingExpense?.originalCurrency ?? flatCurrency;
  const currencyPair = `${inputCurrency}->${flatCurrency}`;

  useEffect(() => {
    if (inputCurrency === flatCurrency) {
      return;
    }
    if (
      existingExpense?.originalCurrency === inputCurrency &&
      existingExpense.exchangeRate !== undefined &&
      currencyOverride === null
    ) {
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
  }, [
    currencyOverride,
    currencyPair,
    existingExpense?.exchangeRate,
    existingExpense?.originalCurrency,
    flatCurrency,
    getExchangeRate,
    inputCurrency,
  ]);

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
  const splitPresets = overview?.splitPresets ?? [];
  const isEditing = Boolean(existingExpense);
  const canDelete = existingExpense !== undefined;

  const title = titleOverride ?? existingExpense?.title ?? '';
  const initialAmountStr = existingExpense
    ? ((existingExpense.originalAmountCents ?? existingExpense.amountCents) / 100).toFixed(2)
    : '';
  const amountInput = amountOverride ?? initialAmountStr;
  const paidBy = paidByOverride ?? existingExpense?.paidBy ?? me.id;
  const inferredCategory =
    !isEditing && categoryOverride === undefined ? inferExpenseCategory(title) : undefined;
  const category =
    categoryOverride === undefined
      ? (existingExpense?.category ?? inferredCategory)
      : (categoryOverride ?? undefined);
  const note = noteOverride ?? existingExpense?.note ?? '';
  const selectedDateMs = dateMsOverride ?? existingExpense?.expenseDate ?? nowMs;
  const splitType: FinanceSplitType = splitTypeOverride ?? existingExpense?.splitType ?? 'equal';

  const isForeignCurrency = inputCurrency !== flat.currency;
  const hasStoredRate =
    existingExpense?.originalCurrency === inputCurrency &&
    existingExpense.exchangeRate !== undefined &&
    currencyOverride === null;
  const activeExchangeRate = !isForeignCurrency
    ? 1
    : exchangeRateState?.pair === currencyPair
      ? exchangeRateState.rate
      : (existingExpense?.exchangeRate ?? 1);
  const rateLoading =
    isForeignCurrency && !hasStoredRate && exchangeRateState?.pair !== currencyPair;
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
    !uploadingReceipt &&
    !rateLoading &&
    !rateError &&
    title.trim().length > 0 &&
    amountCents !== null &&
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
  const canSavePreset =
    (splitType === 'shares' && totalWeight > 0) ||
    (splitType === 'percent' && Math.abs(totalWeight - 100) <= 0.01);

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

  const effectiveReceiptUri =
    receiptStorageOverride === null
      ? null
      : (localReceiptUri ?? existingExpense?.receiptUrl ?? null);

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

  async function handleSavePreset() {
    if (!presetNameInput || !presetNameInput.trim() || !canSavePreset) return;
    if (splitType !== 'shares' && splitType !== 'percent') return;

    const weights: Record<string, number> = {};
    for (const entry of parsedWeights) {
      if (entry.weight > 0) {
        weights[entry.userId] = entry.weight;
      }
    }
    try {
      await saveSplitPreset({
        flatId: flat.id,
        name: presetNameInput.trim(),
        splitType,
        weights,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast({ message: `Saved preset "${presetNameInput.trim()}"`, tone: 'success' });
      setPresetNameInput(null);
    } catch (err) {
      Alert.alert('Error', extractConvexErrorMessage(err, 'Could not save preset.'));
    }
  }

  function handleLongPressPreset(preset: (typeof splitPresets)[number]) {
    Alert.alert(`Delete preset "${preset.name}"?`, 'Past expenses are not affected.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void deleteSplitPreset({ presetId: preset.id }).then(() => {
            showToast({ message: `Deleted "${preset.name}"`, tone: 'neutral' });
          });
        },
      },
    ]);
  }

  function handleAttachReceipt() {
    Alert.alert('Attach receipt', 'Choose a source for the receipt photo.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Photo library', onPress: () => void runReceiptUpload('library') },
      { text: 'Take photo', onPress: () => void runReceiptUpload('camera') },
    ]);
  }

  async function runReceiptUpload(source: 'library' | 'camera') {
    const asset = await pickReceiptImage(source);
    if (!asset) return;
    setUploadingReceipt(true);
    try {
      const uploadUrl = await generateReceiptUploadUrl({ flatId: flat.id });
      const storageId = (await uploadReceiptToConvex(uploadUrl, asset)) as Id<'_storage'>;
      setReceiptStorageOverride(storageId);
      setLocalReceiptUri(asset.uri);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast({ message: 'Receipt attached', tone: 'success' });
    } catch (err) {
      Alert.alert('Upload failed', extractConvexErrorMessage(err, 'Could not upload receipt.'));
    } finally {
      setUploadingReceipt(false);
    }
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
        originalAmountCents: isForeignCurrency ? (rawEnteredCents ?? undefined) : undefined,
        originalCurrency: isForeignCurrency ? inputCurrency : undefined,
        exchangeRate: isForeignCurrency ? activeExchangeRate : undefined,
        splitType,
        participantIds: splitResolution.participantIds,
        customSplits: splitResolution.customSplits,
        weightedSplits: splitResolution.weightedSplits,
      };

      if (existingExpense) {
        await updateExpense({
          expenseId: existingExpense.id,
          receiptStorageId: receiptStorageOverride,
          ...sharedPayload,
        });
      } else {
        await createExpense({
          flatId: flat.id,
          receiptStorageId: receiptStorageOverride ?? undefined,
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
        title={isEditing ? t('modals.editExpense') : t('modals.addExpense')}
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
        {/* Hero Amount + Currency + Description Card */}
        <Card padded={false} className="overflow-hidden">
          <View className="px-4 pt-3.5 pb-2.5">
            <View className="flex-row items-center justify-between gap-2">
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
              placeholder={t('finances.form.titlePlaceholder')}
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

          {/* Split Row + Presets + Unified Roommate Checklist */}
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
                      onLongPress={() => handleLongPressPreset(preset)}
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
                <View className="border-t border-border/60 py-2 pr-4 pl-10">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text
                      className={`text-xs font-medium tabular-nums ${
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
                        ? `Total: ${Number(totalWeight.toFixed(2))}%`
                        : `Total: ${Number(totalWeight.toFixed(2))} shares`}
                    </Text>

                    {canSavePreset && presetNameInput === null ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setPresetNameInput('')}
                        hitSlop={8}
                        className="flex-row items-center gap-1 active:opacity-70"
                      >
                        <BookmarkPlus size={13} color={colors.accent} strokeWidth={2.2} />
                        <Text className="text-xs font-semibold text-accent">
                          {t('finances.form.savePreset')}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {presetNameInput !== null ? (
                    <View className="mt-2 flex-row items-center gap-2">
                      <TextInput
                        value={presetNameInput}
                        onChangeText={setPresetNameInput}
                        placeholder={t('finances.form.presetNamePlaceholder')}
                        placeholderTextColor={colors.inkMuted}
                        autoFocus
                        className="flex-1 rounded-lg bg-surface px-2.5 py-1.5 text-[12px] text-ink"
                      />
                      <Button
                        label={t('common.save')}
                        size="sm"
                        disabled={presetNameInput.trim().length === 0}
                        onPress={() => void handleSavePreset()}
                        className="px-3 py-1.5"
                      />
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setPresetNameInput(null)}
                        hitSlop={8}
                        className="p-1"
                      >
                        <X size={15} color={colors.inkMuted} strokeWidth={2} />
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>

          {/* Category Row */}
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

          {/* Date Row */}
          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Calendar size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">{t('common.date')}</Text>
            </View>
            <NativeDatePicker
              value={new Date(selectedDateMs)}
              maxDate={new Date(nowMs)}
              disabled={pending}
              onChange={(date) => setDateMsOverride(date.getTime())}
            />
          </View>

          {/* Receipt Row */}
          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Camera size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">{t('finances.form.receipt')}</Text>
            </View>
            {uploadingReceipt ? (
              <ActivityIndicator size="small" />
            ) : effectiveReceiptUri ? (
              <View className="flex-row items-center gap-2">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="View receipt"
                  onPress={() => setReceiptLightboxOpen(true)}
                  className="overflow-hidden rounded-lg border border-border"
                >
                  <Image
                    source={{ uri: effectiveReceiptUri }}
                    style={{ width: 34, height: 34 }}
                    contentFit="cover"
                  />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Remove receipt"
                  onPress={() => {
                    setReceiptStorageOverride(null);
                    setLocalReceiptUri(null);
                  }}
                  hitSlop={8}
                  className="p-1 active:opacity-60"
                >
                  <X size={16} color={colors.inkMuted} strokeWidth={2.2} />
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                disabled={pending}
                onPress={handleAttachReceipt}
                hitSlop={8}
                className="active:opacity-60"
              >
                <Text className="text-[15px] font-medium text-accent">Attach photo</Text>
              </Pressable>
            )}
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
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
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
            className="mt-2 py-2.5"
          />
        ) : null}
      </KeyboardAwareScrollView>

      {/* Receipt Lightbox */}
      <Modal
        visible={receiptLightboxOpen && effectiveReceiptUri !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setReceiptLightboxOpen(false)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close receipt preview"
          onPress={() => setReceiptLightboxOpen(false)}
          className="flex-1 items-center justify-center bg-black/85 p-6"
        >
          {effectiveReceiptUri ? (
            <Image
              source={{ uri: effectiveReceiptUri }}
              style={{ width: '100%', height: '80%' }}
              contentFit="contain"
            />
          ) : null}
        </Pressable>
      </Modal>
    </SheetContainer>
  );
}
