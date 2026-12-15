import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Minus, Plus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Chip, Input, SectionLabel, SheetContainer, SheetHeader } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { evaluateAmountExpressionToCents } from '@/domain/finances/splits';
import { COMMON_STORES, SHOPPING_CATEGORIES, formatStoreTag } from '@/domain/shopping/offline';
import { formatCentsForInput } from '@/domain/shopping/pricing';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { AisleIcon } from '@/features/shopping/aisle-icon';
import { PriceHistorySection } from '@/features/shopping/price-history-section';
import { useThemeColors } from '@/lib/theme';

function stepQuantity(current: string, delta: 1 | -1): string {
  const trimmed = current.trim();
  if (trimmed.length === 0) {
    return delta > 0 ? '2' : '';
  }
  const match = /^(\d+)(.*)$/.exec(trimmed);
  if (!match?.[1]) {
    return delta > 0 ? `2 ${trimmed}` : trimmed;
  }
  const num = Number.parseInt(match[1], 10);
  const rest = match[2] ?? '';
  const next = num + delta;
  if (next <= 0) {
    return '';
  }
  return `${next}${rest}`;
}

export default function ShoppingItemFormModal() {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ itemId?: string }>();
  const itemId =
    typeof params.itemId === 'string' ? (params.itemId as Id<'shoppingItems'>) : undefined;

  const myFlat = useQuery(api.flats.getMyFlat);
  const flatId = myFlat?.flat.id;
  const items = useQuery(api.shopping.listItems, flatId ? { flatId } : 'skip');

  const updateItem = useMutation(api.shopping.updateItem);
  const removeItem = useMutation(api.shopping.removeItem);

  const existing = itemId ? items?.find((item) => item.id === itemId) : undefined;

  const [nameOverride, setNameOverride] = useState<string | null>(null);
  const [quantityOverride, setQuantityOverride] = useState<string | null>(null);
  const [priceOverride, setPriceOverride] = useState<string | null>(null);
  const [noteOverride, setNoteOverride] = useState<string | null>(null);
  const [categoryOverride, setCategoryOverride] = useState<string | null | undefined>(undefined);
  const [storeOverride, setStoreOverride] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (myFlat === undefined || items === undefined) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (!existing) {
    return null;
  }

  const name = nameOverride ?? existing.name;
  const quantity = quantityOverride ?? existing.quantity ?? '';
  const priceText =
    priceOverride !== null
      ? priceOverride
      : existing.priceConfirmed && existing.unitPriceCents
        ? formatCentsForInput(existing.unitPriceCents)
        : '';
  const pricePlaceholder =
    !existing.priceConfirmed && existing.unitPriceCents
      ? `~${formatCentsForInput(existing.unitPriceCents)}`
      : '0.00';
  const flatCurrency = myFlat?.flat.currency ?? 'EUR';
  const note = noteOverride ?? existing.note ?? '';
  const category =
    categoryOverride === undefined ? existing.category : (categoryOverride ?? undefined);
  const store = storeOverride ?? existing.store ?? '';

  const storeChoices = Array.from(
    new Set([
      ...COMMON_STORES,
      ...(items ?? []).map((item) => item.store).filter((s): s is string => Boolean(s)),
    ]),
  );

  const canSubmit = !pending && name.trim().length > 0;

  async function handleSave() {
    if (!canSubmit || !existing) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      let unitPriceCentsArg: number | null | undefined = undefined;
      if (priceOverride !== null) {
        const trimmedPrice = priceOverride.trim();
        if (trimmedPrice.length === 0) {
          unitPriceCentsArg = null;
        } else {
          const parsed = evaluateAmountExpressionToCents(trimmedPrice);
          if (parsed === null || parsed <= 0) {
            setError('Enter a valid price greater than zero.');
            setPending(false);
            return;
          }
          unitPriceCentsArg = parsed;
        }
      }

      await updateItem({
        itemId: existing.id,
        name: name.trim(),
        category: category ?? '',
        store: formatStoreTag(store) ?? '',
        quantity: quantity.trim(),
        note: note.trim(),
        ...(unitPriceCentsArg !== undefined ? { unitPriceCents: unitPriceCentsArg } : {}),
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not update item.'));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPending(false);
    }
  }

  async function handleDelete() {
    if (!existing || pending) {
      return;
    }
    setPending(true);
    try {
      await removeItem({ itemId: existing.id });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      router.back();
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not remove item.'));
      setPending(false);
    }
  }

  return (
    <SheetContainer>
      <SheetHeader
        title={t('modals.editItem')}
        canSave={canSubmit}
        saving={pending}
        saveLabel={t('common.save')}
        onSave={() => void handleSave()}
      />
      <KeyboardAwareScrollView
        className="flex-1"
        bottomOffset={24}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 20 }}
      >
        <View>
          <SectionLabel className="mb-1.5 px-1">{t('shopping.form.itemName')}</SectionLabel>
          <Input
            value={name}
            onChangeText={setNameOverride}
            placeholder={t('shopping.form.itemNamePlaceholder')}
            editable={!pending}
            className="bg-surface"
          />
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">{t('shopping.form.quantity')}</SectionLabel>
          <View className="flex-row items-center gap-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Decrease quantity"
              disabled={pending}
              onPress={() => {
                setQuantityOverride(stepQuantity(quantity, -1));
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              className="h-11 w-11 items-center justify-center rounded-xl bg-surface active:opacity-70"
            >
              <Minus size={18} color={colors.ink} strokeWidth={2} />
            </Pressable>
            <Input
              value={quantity}
              onChangeText={setQuantityOverride}
              placeholder={t('shopping.form.quantityPlaceholder')}
              editable={!pending}
              className="h-11 flex-1 bg-surface py-0 text-center font-medium"
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Increase quantity"
              disabled={pending}
              onPress={() => {
                setQuantityOverride(stepQuantity(quantity, 1));
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              className="h-11 w-11 items-center justify-center rounded-xl bg-surface active:opacity-70"
            >
              <Plus size={18} color={colors.ink} strokeWidth={2} />
            </Pressable>
          </View>
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">
            Unit price ({flatCurrency}, optional)
          </SectionLabel>
          <Input
            value={priceText}
            onChangeText={setPriceOverride}
            placeholder={pricePlaceholder}
            keyboardType="decimal-pad"
            editable={!pending}
            className="bg-surface tabular-nums"
          />
        </View>

        <View>
          <SectionLabel className="mb-2 px-1">{t('common.category')}</SectionLabel>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="-mx-5"
            contentContainerStyle={{ gap: 12, paddingHorizontal: 20, paddingVertical: 2 }}
          >
            {SHOPPING_CATEGORIES.map((cat) => {
              const isSelected = (category ?? 'Other') === cat;
              return (
                <Pressable
                  key={cat}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setCategoryOverride(cat === 'Other' ? null : cat);
                  }}
                  className="w-14 items-center active:opacity-75"
                >
                  <View
                    className={`h-14 w-14 items-center justify-center rounded-2xl ${
                      isSelected ? 'bg-accent' : 'border border-border bg-surface'
                    }`}
                  >
                    <AisleIcon
                      category={cat}
                      size={24}
                      strokeWidth={1.85}
                      color={isSelected ? '#ffffff' : colors.inkMuted}
                    />
                  </View>
                  <Text
                    numberOfLines={1}
                    className={`mt-1.5 text-center text-[11px] ${
                      isSelected ? 'font-semibold text-accent' : 'font-medium text-ink-muted'
                    }`}
                  >
                    {t(`aisles.${cat}`)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Store (optional)</SectionLabel>
          <View className="mb-2 flex-row flex-wrap gap-2">
            {storeChoices.map((choice) => {
              const isSelected = store.trim().toLowerCase() === choice.toLowerCase();
              return (
                <Chip
                  key={choice}
                  label={choice}
                  tone="ink"
                  selected={isSelected}
                  onPress={() => setStoreOverride(isSelected ? '' : choice)}
                />
              );
            })}
          </View>
          <Input
            value={store}
            onChangeText={setStoreOverride}
            placeholder="Any store, e.g. dm, REWE, Asia…"
            editable={!pending}
            className="bg-surface"
          />
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Note (optional)</SectionLabel>
          <Input
            value={note}
            onChangeText={setNoteOverride}
            placeholder="Brand, flavor, organic, etc."
            editable={!pending}
            className="bg-surface"
          />
        </View>

        {flatId ? (
          <PriceHistorySection
            flatId={flatId}
            currency={flatCurrency}
            itemName={existing.name}
          />
        ) : null}

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        <Button
          label="Remove from list"
          icon={<Trash2 size={15} color={colors.danger} strokeWidth={2} />}
          variant="destructive-outline"
          size="sm"
          disabled={pending}
          onPress={() => void handleDelete()}
          className="py-2.5"
        />
      </KeyboardAwareScrollView>
    </SheetContainer>
  );
}
