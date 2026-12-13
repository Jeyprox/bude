import { useQuery } from 'convex/react';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Check, Plus, Receipt, ShoppingBag, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScreenShell } from '@/components/screen-shell';
import { Badge, Button, Card, Chip, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import {
  SHOPPING_CATEGORIES,
  filterCatalogSuggestions,
  parseSmartShoppingInput,
} from '@/domain/shopping/offline';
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

function GlassBar({
  borderRadius,
  interactive = false,
  className,
  children,
}: {
  borderRadius: number;
  interactive?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const isDark = useColorScheme() === 'dark';
  const useNativeGlass = Platform.OS === 'ios' && isLiquidGlassAvailable();

  if (useNativeGlass) {
    return (
      <GlassView
        glassEffectStyle="regular"
        isInteractive={interactive}
        tintColor={isDark ? 'rgba(25, 27, 26, 0.45)' : 'rgba(255, 255, 255, 0.55)'}
        style={{
          borderRadius,
          overflow: 'hidden',
          borderWidth: 0.5,
          borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(20, 22, 21, 0.08)',
        }}
        className={className}
      >
        {children}
      </GlassView>
    );
  }

  return (
    <View
      style={{
        borderRadius,
        overflow: 'hidden',
        backgroundColor: isDark ? 'rgba(25, 27, 26, 0.94)' : 'rgba(255, 255, 255, 0.94)',
        borderWidth: 1,
        borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(20, 22, 21, 0.08)',
        shadowColor: '#000000',
        shadowOpacity: isDark ? 0.24 : 0.05,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 2 },
        elevation: 3,
      }}
      className={className}
    >
      {children}
    </View>
  );
}

export default function ShoppingScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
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

  const [rawInput, setRawInput] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | undefined>(undefined);
  const [activeFilter, setActiveFilter] = useState<string>(ALL_CATEGORY);
  const [submitting, setSubmitting] = useState(false);

  const parsed = useMemo(() => parseSmartShoppingInput(rawInput), [rawInput]);

  const suggestions = useMemo(
    () => filterCatalogSuggestions(catalog, parsed.name, 4),
    [catalog, parsed.name],
  );

  const effectiveCategory = parsed.category ?? selectedCategory;
  const hasTyping = rawInput.trim().length > 0;
  const hasParsedDetails = Boolean(parsed.quantity || parsed.note || parsed.category);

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
    const nameToSave = (override?.name ?? parsed.name).trim();
    if (nameToSave.length === 0 || submitting) {
      return;
    }

    const exactCatalogMatch = catalog.find(
      (entry) => entry.normalizedName === nameToSave.toLowerCase(),
    );

    setSubmitting(true);
    try {
      await addItem({
        name: nameToSave,
        category: override?.category ?? effectiveCategory ?? exactCatalogMatch?.defaultCategory,
        quantity: parsed.quantity,
        note: parsed.note,
      });
      setRawInput('');
      setSelectedCategory(undefined);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } finally {
      setSubmitting(false);
    }
  }

  function handleSelectSuggestion(entry: CatalogEntryView) {
    void handleAdd({
      name: entry.displayName,
      category: effectiveCategory ?? entry.defaultCategory,
    });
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

  // On iOS, NativeTabs renders its own SafeAreaProvider where insets.bottom equals the tab bar height.
  // On Android, the tab viewport sits above the Material bottom nav bar (insets.bottom = 0 when visible),
  // while KeyboardStickyView's height.value is measured from the full window bottom.
  const closedBottomOffset = Platform.OS === 'ios' ? -(insets.bottom + 8) : -12;
  const openedBottomOffset = -8;
  const canAdd = parsed.name.length > 0 && !submitting;

  return (
    <ScreenShell title="Shopping" subtitle={subtitle}>
      <ScrollView
        className="flex-1 bg-canvas"
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: 96,
          gap: 16,
        }}
      >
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
              Type below — e.g. &ldquo;2L oat milk&rdquo;, &ldquo;500g pasta (whole wheat)&rdquo;,
              or &ldquo;2 Rollen Klopapier @dm&rdquo;.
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
      </ScrollView>

      {/* Fixed bottom floating Glass quick-add bar */}
      <KeyboardStickyView
        offset={{ closed: closedBottomOffset, opened: openedBottomOffset }}
        style={{ position: 'absolute', left: 16, right: 16, bottom: 0 }}
      >
        <View className="gap-2">
          {showStatusPill ? (
            <View pointerEvents="none" className="items-center">
              <View className="flex-row items-center gap-2 rounded-full bg-ink px-3.5 py-1.5 shadow-sm">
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

          {hasTyping && (suggestions.length > 0 || hasParsedDetails) ? (
            <GlassBar borderRadius={20}>
              {hasParsedDetails ? (
                <View className="px-4 py-2">
                  <Text className="text-xs text-ink-muted">
                    <Text className="font-semibold text-ink">{parsed.name}</Text>
                    {parsed.quantity ? (
                      <Text className="font-semibold text-accent">{`, ${parsed.quantity}`}</Text>
                    ) : null}
                    {parsed.note ? `, ${parsed.note}` : ''}
                    {parsed.category ? `, ${parsed.category}` : ''}
                  </Text>
                </View>
              ) : null}

              {suggestions.map((entry, idx) => (
                <Pressable
                  key={entry.id}
                  accessibilityRole="button"
                  onPress={() => handleSelectSuggestion(entry)}
                  className={`flex-row items-center justify-between px-4 py-2.5 active:opacity-70 ${
                    idx > 0 || hasParsedDetails ? 'border-t border-border/70' : ''
                  }`}
                >
                  <View className="flex-1 flex-row items-center gap-2">
                    <Text className="text-sm font-medium text-ink">
                      {parsed.quantity ? `${parsed.quantity} ` : ''}
                      {entry.displayName}
                    </Text>
                    {entry.defaultCategory ? (
                      <Text className="text-xs text-ink-muted">{entry.defaultCategory}</Text>
                    ) : null}
                  </View>
                  <Text className="text-xs text-ink-muted">×{entry.useCount}</Text>
                </Pressable>
              ))}
            </GlassBar>
          ) : null}

          {hasTyping ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <View className="flex-row gap-1.5">
                {SHOPPING_CATEGORIES.map((category) => (
                  <Chip
                    key={category}
                    label={category}
                    selected={effectiveCategory === category}
                    onPress={() =>
                      setSelectedCategory((prev) => (prev === category ? undefined : category))
                    }
                  />
                ))}
              </View>
            </ScrollView>
          ) : null}

          <GlassBar borderRadius={28} interactive>
            <View className="flex-row items-center gap-2 py-1.5 pr-1.5 pl-4">
              <TextInput
                value={rawInput}
                onChangeText={setRawInput}
                placeholder="Add item, e.g. 2L oat milk…"
                placeholderTextColor={colors.inkMuted}
                returnKeyType="done"
                onSubmitEditing={() => void handleAdd()}
                className="flex-1 py-2 text-[16px] text-ink"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add item"
                disabled={!canAdd}
                onPress={() => void handleAdd()}
                style={{
                  backgroundColor: canAdd ? colors.accent : colors.surfaceMuted,
                }}
                className="h-9 w-9 items-center justify-center rounded-full active:opacity-80"
              >
                <Plus size={19} color={canAdd ? '#ffffff' : colors.inkMuted} strokeWidth={2.4} />
              </Pressable>
            </View>
          </GlassBar>
        </View>
      </KeyboardStickyView>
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
          <View className="flex-row flex-wrap items-baseline gap-2">
            <Text
              className={`text-[16px] font-medium ${
                item.isChecked ? 'text-ink-muted line-through' : 'text-ink'
              }`}
            >
              {item.name}
            </Text>
            {item.quantity ? (
              <Text className="text-xs font-semibold text-accent tabular-nums">
                {item.quantity}
              </Text>
            ) : null}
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
