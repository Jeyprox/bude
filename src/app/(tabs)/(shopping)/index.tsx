import { useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Check, Plus, Receipt, ShoppingBag, SlidersHorizontal, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ScreenShell } from '@/components/screen-shell';
import { Badge, Button, Card, Chip, Input, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { SHOPPING_CATEGORIES, filterCatalogSuggestions } from '@/domain/shopping/offline';
import type { CatalogEntryView, ShoppingItemView } from '@/domain/shopping/offline';
import { useShoppingList } from '@/features/shopping/use-shopping-list';
import { useThemeColors } from '@/lib/theme';

const ALL_CATEGORY = 'All';

interface CategoryGroup {
  category: string;
  items: ShoppingItemView[];
}

function groupByCategory(items: readonly ShoppingItemView[]): CategoryGroup[] {
  const map = new Map<string, ShoppingItemView[]>();
  for (const item of items) {
    const key = item.category?.trim() || 'Other';
    const existing = map.get(key);
    if (existing) {
      existing.push(item);
    } else {
      map.set(key, [item]);
    }
  }

  const order = new Map<string, number>(SHOPPING_CATEGORIES.map((c, idx) => [c, idx]));
  return Array.from(map.entries())
    .sort(([a], [b]) => {
      const aIdx = order.get(a) ?? 999;
      const bIdx = order.get(b) ?? 999;
      if (aIdx !== bIdx) {
        return aIdx - bIdx;
      }
      return a.localeCompare(b);
    })
    .map(([category, groupItems]) => ({ category, items: groupItems }));
}

export default function ShoppingScreen() {
  const colors = useThemeColors();
  const myFlat = useQuery(api.flats.getMyFlat);
  const flatId = myFlat?.flat.id;

  const {
    items,
    catalog,
    isOffline,
    isSyncingOffline,
    offlinePendingCount,
    isInitialLoading,
    addItem,
    toggleItem,
    removeItem,
    clearChecked,
  } = useShoppingList(flatId);

  const [itemName, setItemName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [selectedAddCategory, setSelectedAddCategory] = useState<string | undefined>(undefined);
  const [showDetails, setShowDetails] = useState(false);
  const [activeFilter, setActiveFilter] = useState<string>(ALL_CATEGORY);
  const [submitting, setSubmitting] = useState(false);

  const suggestions = useMemo(
    () => filterCatalogSuggestions(catalog, itemName, 5),
    [catalog, itemName],
  );

  const availableCategories = useMemo(() => {
    const present = new Set<string>();
    for (const item of items) {
      if (item.category) {
        present.add(item.category);
      }
    }
    const ordered: string[] = [ALL_CATEGORY];
    for (const preset of SHOPPING_CATEGORIES) {
      if (present.has(preset)) {
        ordered.push(preset);
        present.delete(preset);
      }
    }
    for (const extra of Array.from(present).sort()) {
      ordered.push(extra);
    }
    return ordered;
  }, [items]);

  const effectiveFilter = availableCategories.includes(activeFilter) ? activeFilter : ALL_CATEGORY;

  const filteredItems = useMemo(() => {
    if (effectiveFilter === ALL_CATEGORY) {
      return items;
    }
    return items.filter((item) => (item.category ?? 'Other') === effectiveFilter);
  }, [effectiveFilter, items]);

  const uncheckedItems = useMemo(
    () => filteredItems.filter((item) => !item.isChecked),
    [filteredItems],
  );
  const checkedItems = useMemo(
    () => filteredItems.filter((item) => item.isChecked),
    [filteredItems],
  );
  const allCheckedCount = useMemo(() => items.filter((item) => item.isChecked).length, [items]);
  const allUncheckedCount = items.length - allCheckedCount;

  const groupedUnchecked = useMemo(() => groupByCategory(uncheckedItems), [uncheckedItems]);

  async function handleAdd(override?: { name: string; category?: string }) {
    const nameToSave = (override?.name ?? itemName).trim();
    if (nameToSave.length === 0 || submitting) {
      return;
    }

    setSubmitting(true);
    try {
      await addItem({
        name: nameToSave,
        category: override?.category ?? selectedAddCategory,
        quantity: quantity.trim() || undefined,
        note: note.trim() || undefined,
      });
      setItemName('');
      setQuantity('');
      setNote('');
      setSelectedAddCategory(undefined);
      setShowDetails(false);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } finally {
      setSubmitting(false);
    }
  }

  function handleSelectSuggestion(entry: CatalogEntryView) {
    if (showDetails) {
      setItemName(entry.displayName);
      if (entry.defaultCategory) {
        setSelectedAddCategory(entry.defaultCategory);
      }
      return;
    }
    void handleAdd({ name: entry.displayName, category: entry.defaultCategory });
  }

  function handleToggle(item: ShoppingItemView) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void toggleItem(item.id, !item.isChecked);
  }

  function handleRemove(item: ShoppingItemView) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void removeItem(item.id);
  }

  function handleClearChecked() {
    if (isOffline) {
      Alert.alert('Offline', 'Reconnect before clearing checked items in bulk.');
      return;
    }
    Alert.alert(
      'Clear checked items?',
      `Remove all ${allCheckedCount} checked ${allCheckedCount === 1 ? 'item' : 'items'} without creating an expense?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => {
            void clearChecked();
          },
        },
      ],
    );
  }

  function handleCheckout() {
    if (isOffline) {
      Alert.alert('Offline', 'Reconnect to save your receipt to Shared Finances.');
      return;
    }
    if (offlinePendingCount > 0) {
      Alert.alert('Syncing changes', 'Wait a moment for offline check-offs to finish syncing.');
      return;
    }
    router.push('/checkout-expense');
  }

  const showStatusPill = isOffline || isSyncingOffline || offlinePendingCount > 0;
  const subtitle =
    allUncheckedCount === 0
      ? 'All stocked up'
      : `${allUncheckedCount} ${allUncheckedCount === 1 ? 'item' : 'items'} to buy`;

  return (
    <ScreenShell title="Shopping" subtitle={subtitle}>
      <KeyboardAwareScrollView
        className="flex-1 bg-canvas"
        bottomOffset={32}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 16 }}
      >
        {/* Quick-add card with catalog autocomplete */}
        <Card className="p-4">
          <View className="flex-row items-center gap-2">
            <Input
              value={itemName}
              onChangeText={setItemName}
              placeholder="Add groceries, dm, household…"
              returnKeyType="done"
              onSubmitEditing={() => void handleAdd()}
              className="flex-1 py-2.5"
            />
            <Button
              accessibilityLabel="Add item"
              icon={<Plus size={20} color="#ffffff" strokeWidth={2.25} />}
              size="sm"
              disabled={itemName.trim().length === 0 || submitting}
              onPress={() => void handleAdd()}
              className="h-11 w-11 px-0 py-0"
            />
          </View>

          {suggestions.length > 0 ? (
            <View className="mt-2.5 overflow-hidden rounded-2xl border border-border bg-surface-muted">
              {suggestions.map((entry, idx) => (
                <Pressable
                  key={entry.id}
                  accessibilityRole="button"
                  onPress={() => handleSelectSuggestion(entry)}
                  className={`flex-row items-center justify-between px-3.5 py-2.5 active:opacity-75 ${
                    idx > 0 ? 'border-t border-border' : ''
                  }`}
                >
                  <View className="flex-1 flex-row items-center gap-2">
                    <Text className="text-sm font-medium text-ink">{entry.displayName}</Text>
                    {entry.defaultCategory ? <Badge label={entry.defaultCategory} /> : null}
                  </View>
                  <Text className="text-xs text-ink-muted">×{entry.useCount}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <Pressable
            accessibilityRole="button"
            onPress={() => setShowDetails((prev) => !prev)}
            className="mt-2.5 flex-row items-center gap-1.5 py-0.5"
          >
            <SlidersHorizontal size={13} color={colors.inkMuted} strokeWidth={2} />
            <Text className="text-xs font-medium text-ink-muted">
              {showDetails
                ? 'Hide details'
                : selectedAddCategory || quantity || note
                  ? [selectedAddCategory, quantity, note].filter(Boolean).join(', ')
                  : 'Category, quantity or note'}
            </Text>
          </Pressable>

          {showDetails ? (
            <View className="mt-3 gap-3 border-t border-border pt-3">
              <View className="flex-row gap-2">
                <Input
                  value={quantity}
                  onChangeText={setQuantity}
                  placeholder="Qty (e.g. 2L, 500g)"
                  className="flex-1 px-3 py-2 text-sm"
                />
                <Input
                  value={note}
                  onChangeText={setNote}
                  placeholder="Note (e.g. oat, unsweetened)"
                  className="flex-1 px-3 py-2 text-sm"
                />
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="flex-row gap-1.5">
                  {SHOPPING_CATEGORIES.map((category) => (
                    <Chip
                      key={category}
                      label={category}
                      selected={selectedAddCategory === category}
                      onPress={() =>
                        setSelectedAddCategory((prev) => (prev === category ? undefined : category))
                      }
                    />
                  ))}
                </View>
              </ScrollView>
            </View>
          ) : null}
        </Card>

        {availableCategories.length > 2 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View className="flex-row gap-2">
              {availableCategories.map((category) => (
                <Chip
                  key={category}
                  label={category}
                  tone="ink"
                  selected={effectiveFilter === category}
                  onPress={() => setActiveFilter(category)}
                />
              ))}
            </View>
          </ScrollView>
        ) : null}

        {isInitialLoading ? (
          <View className="items-center py-12">
            <ActivityIndicator size="large" />
          </View>
        ) : items.length === 0 ? (
          <Card className="items-center py-10">
            <View className="mb-3 h-11 w-11 items-center justify-center rounded-full bg-surface-muted">
              <ShoppingBag size={20} color={colors.inkMuted} strokeWidth={1.75} />
            </View>
            <Text className="text-base font-semibold text-ink">Nothing on the list</Text>
            <Text className="mt-1 text-center text-sm text-ink-muted">
              Add items above — your flat&apos;s catalog remembers past items and categories.
            </Text>
          </Card>
        ) : (
          <>
            {groupedUnchecked.map((group) => (
              <View key={group.category}>
                <SectionLabel className="mb-2 px-1">{group.category}</SectionLabel>
                <Card padded={false} className="px-4 py-1">
                  {group.items.map((item, idx) => (
                    <ShoppingRow
                      key={item.id}
                      item={item}
                      showDivider={idx > 0}
                      onToggle={handleToggle}
                      onRemove={handleRemove}
                    />
                  ))}
                </Card>
              </View>
            ))}

            {checkedItems.length > 0 ? (
              <View>
                <View className="mb-2 flex-row items-center justify-between px-1">
                  <SectionLabel>In cart ({checkedItems.length})</SectionLabel>
                  <Pressable accessibilityRole="button" onPress={handleClearChecked} hitSlop={8}>
                    <Text className="text-xs font-medium text-ink-muted">Clear</Text>
                  </Pressable>
                </View>

                <Card padded={false} className="px-4 py-1">
                  {checkedItems.map((item, idx) => (
                    <ShoppingRow
                      key={item.id}
                      item={item}
                      showDivider={idx > 0}
                      onToggle={handleToggle}
                      onRemove={handleRemove}
                    />
                  ))}
                </Card>

                <Button
                  label={`Checkout to expense (${allCheckedCount})`}
                  icon={<Receipt size={17} color="#ffffff" strokeWidth={2} />}
                  onPress={handleCheckout}
                  className="mt-3"
                />
              </View>
            ) : null}
          </>
        )}
      </KeyboardAwareScrollView>

      {showStatusPill ? (
        <View
          pointerEvents="none"
          className="absolute right-0 bottom-safe-offset-16 left-0 items-center"
        >
          <View className="flex-row items-center gap-2 rounded-full bg-ink px-4 py-2 shadow-sm">
            <View
              className={`h-2 w-2 rounded-full ${isOffline ? 'bg-warning' : 'bg-accent-soft'}`}
            />
            <Text className="text-xs font-medium text-canvas">
              {isOffline
                ? offlinePendingCount > 0
                  ? `Offline, ${offlinePendingCount} queued`
                  : 'Offline, saved locally'
                : `Syncing ${offlinePendingCount} offline ${offlinePendingCount === 1 ? 'change' : 'changes'}…`}
            </Text>
          </View>
        </View>
      ) : null}
    </ScreenShell>
  );
}

function ShoppingRow({
  item,
  showDivider,
  onToggle,
  onRemove,
}: {
  item: ShoppingItemView;
  showDivider: boolean;
  onToggle: (item: ShoppingItemView) => void;
  onRemove: (item: ShoppingItemView) => void;
}) {
  const colors = useThemeColors();

  return (
    <View
      className={`flex-row items-center justify-between py-2.5 ${
        showDivider ? 'border-t border-border' : ''
      }`}
    >
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.isChecked }}
        onPress={() => onToggle(item)}
        className="flex-1 flex-row items-center gap-3 pr-2"
      >
        <View
          className={`h-6 w-6 items-center justify-center rounded-full border-2 ${
            item.isChecked ? 'border-success bg-success' : 'border-ink-muted/40'
          }`}
        >
          {item.isChecked ? <Check size={14} color="#ffffff" strokeWidth={2.75} /> : null}
        </View>

        <View className="flex-1">
          <View className="flex-row flex-wrap items-center gap-1.5">
            <Text
              className={`text-base font-medium ${
                item.isChecked ? 'text-ink-muted line-through' : 'text-ink'
              }`}
            >
              {item.name}
            </Text>
            {item.quantity ? <Badge label={item.quantity} /> : null}
            {item.isPendingSync ? <Badge label="Queued" tone="warning" /> : null}
          </View>
          {item.note ? <Text className="mt-0.5 text-xs text-ink-muted">{item.note}</Text> : null}
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove ${item.name}`}
        onPress={() => onRemove(item)}
        hitSlop={10}
        className="p-1.5"
      >
        <X size={16} color={colors.inkMuted} strokeWidth={2} />
      </Pressable>
    </View>
  );
}
