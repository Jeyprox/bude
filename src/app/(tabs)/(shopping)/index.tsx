import { useMutation, useQuery } from 'convex/react';
import { GlassContainer, GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { Stack, router } from 'expo-router';
import {
  Check,
  ChevronDown,
  Megaphone,
  Plus,
  Receipt,
  ShoppingBag,
  SlidersHorizontal,
  Tag,
  Trash2,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import {
  KeyboardStickyView,
  useReanimatedKeyboardAnimation,
} from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  LinearTransition,
  type SharedValue,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScreenShell } from '@/components/screen-shell';
import { AndroidMenuSheet, Badge, Card, Chip, SectionLabel } from '@/components/ui';
import type { AndroidMenuOption } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import {
  COMMON_STORES,
  SHOPPING_CATEGORIES,
  bumpQuantityString,
  classifyShoppingCategory,
  filterCatalogSuggestions,
  formatCents,
  parseSmartShoppingInput,
} from '@/domain/shopping/offline';
import { computeEstimatedCartTotalCents } from '@/domain/shopping/pricing';
import type { ShoppingCategory } from '@/domain/shopping/aisles';
import type { CatalogEntryView, ShoppingItemView } from '@/domain/shopping/offline';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { AisleIcon } from '@/features/shopping/aisle-icon';
import { useShoppingList } from '@/features/shopping/use-shopping-list';
import { useThemeColors } from '@/lib/theme';

const ALL_STORES_FILTER = '__all__';
const UNTAGGED_STORE_FILTER = '__groceries__';

const LAYOUT_TRANSITION = LinearTransition.duration(220).easing(Easing.out(Easing.cubic));
const ITEM_ENTERING = FadeIn.duration(180);
const ITEM_EXITING = FadeOut.duration(140);

interface CategoryGroup {
  category: string;
  items: ShoppingItemView[];
}

function getEffectiveStore(item: ShoppingItemView): string | undefined {
  const explicit = item.store?.trim();
  if (explicit) return explicit;
  // Back-compat: items saved before stores were split from aisles
  if (item.category?.trim().toLowerCase() === 'dm') return 'dm';
  return undefined;
}

function getEffectiveCategory(item: ShoppingItemView): string {
  const explicit = item.category?.trim();
  if (explicit && explicit.toLowerCase() !== 'dm') {
    if (explicit === 'Dairy') return 'Dairy & Eggs';
    return explicit;
  }
  return classifyShoppingCategory(item.name) ?? 'Other';
}

function groupByCategory(items: readonly ShoppingItemView[]): CategoryGroup[] {
  const map = new Map<string, ShoppingItemView[]>();
  for (const item of items) {
    const key = getEffectiveCategory(item);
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
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const insets = useSafeAreaInsets();

  const translateAisle = (category: string) =>
    (SHOPPING_CATEGORIES as readonly string[]).includes(category)
      ? t(`aisles.${category as ShoppingCategory}`)
      : category;
  const myFlat = useQuery(api.flats.getMyFlat);
  const flatId = myFlat?.flat.id;
  const flatCurrency = myFlat?.flat.currency ?? 'EUR';
  const updateItemMutation = useMutation(api.shopping.updateItem);
  const announceShoppingTrip = useMutation(api.shopping.announceShoppingTrip);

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
  const [activeStoreFilter, setActiveStoreFilter] = useState<string>(ALL_STORES_FILTER);
  const [androidStoreMenuOpen, setAndroidStoreMenuOpen] = useState(false);
  const [androidTripSheetOpen, setAndroidTripSheetOpen] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [cartExpanded, setCartExpanded] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const { height: keyboardHeight } = useReanimatedKeyboardAnimation();
  const composerHeight = useSharedValue(60);
  const tabBarInset = Platform.OS === 'ios' ? insets.bottom : 0;

  const bottomSpacerStyle = useAnimatedStyle(() => {
    const keyboardOverlap = Math.max(0, -keyboardHeight.value - tabBarInset);
    return {
      height: keyboardOverlap + composerHeight.value + 16,
    };
  });

  const chevronRotation = useSharedValue(0);
  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${chevronRotation.value}deg` }],
  }));

  function handleToggleCartExpanded() {
    void Haptics.selectionAsync();
    const next = !cartExpanded;
    setCartExpanded(next);
    chevronRotation.set(
      withTiming(next ? 0 : -90, {
        duration: 180,
        easing: Easing.out(Easing.cubic),
      }),
    );
  }

  const parsed = useMemo(() => parseSmartShoppingInput(rawInput), [rawInput]);

  const suggestions = useMemo(
    () => filterCatalogSuggestions(catalog, parsed.name, 6, locale),
    [catalog, parsed.name, locale],
  );

  const exactCatalogMatch = useMemo(() => {
    const normalized = parsed.name.trim().toLowerCase();
    if (!normalized) return undefined;
    return catalog.find((entry) => entry.normalizedName === normalized);
  }, [catalog, parsed.name]);

  const inferredCategory = useMemo(
    () => (parsed.name ? classifyShoppingCategory(parsed.name) : undefined),
    [parsed.name],
  );

  const effectiveCategory =
    parsed.category ?? selectedCategory ?? exactCatalogMatch?.defaultCategory ?? inferredCategory;
  const effectiveStore = parsed.store ?? exactCatalogMatch?.defaultStore;

  const orderedCategories = useMemo(() => {
    if (!effectiveCategory) {
      return SHOPPING_CATEGORIES;
    }
    return [
      effectiveCategory as (typeof SHOPPING_CATEGORIES)[number],
      ...SHOPPING_CATEGORIES.filter((c) => c !== effectiveCategory),
    ];
  }, [effectiveCategory]);

  const hasTyping = rawInput.trim().length > 0;
  const hasParsedDetails = Boolean(
    parsed.quantity || parsed.note || effectiveCategory || effectiveStore,
  );

  const availableStores = useMemo(() => {
    const present = new Set<string>();
    for (const item of items) {
      const s = getEffectiveStore(item);
      if (s) present.add(s);
    }
    const order = new Map<string, number>(COMMON_STORES.map((s, idx) => [s.toLowerCase(), idx]));
    return Array.from(present).sort((a, b) => {
      const aIdx = order.get(a.toLowerCase()) ?? 999;
      const bIdx = order.get(b.toLowerCase()) ?? 999;
      if (aIdx !== bIdx) return aIdx - bIdx;
      return a.localeCompare(b);
    });
  }, [items]);

  const hasUntaggedItems = useMemo(() => items.some((item) => !getEffectiveStore(item)), [items]);

  const effectiveStoreFilter = useMemo(() => {
    if (availableStores.length === 0) return ALL_STORES_FILTER;
    if (activeStoreFilter === ALL_STORES_FILTER) return ALL_STORES_FILTER;
    if (activeStoreFilter === UNTAGGED_STORE_FILTER && hasUntaggedItems) {
      return UNTAGGED_STORE_FILTER;
    }
    if (availableStores.includes(activeStoreFilter)) return activeStoreFilter;
    return ALL_STORES_FILTER;
  }, [activeStoreFilter, availableStores, hasUntaggedItems]);

  const filteredItems = useMemo(() => {
    if (effectiveStoreFilter === ALL_STORES_FILTER) return items;
    if (effectiveStoreFilter === UNTAGGED_STORE_FILTER) {
      return items.filter((item) => !getEffectiveStore(item));
    }
    return items.filter((item) => getEffectiveStore(item) === effectiveStoreFilter);
  }, [effectiveStoreFilter, items]);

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

  const frequentStaples = useMemo(() => {
    const activeNames = new Set(
      items.filter((item) => !item.isChecked).map((item) => item.name.trim().toLowerCase()),
    );
    return catalog
      .filter((entry) => !activeNames.has(entry.normalizedName))
      .sort((a, b) => b.useCount - a.useCount || a.displayName.localeCompare(b.displayName))
      .slice(0, 8);
  }, [catalog, items]);

  async function handleAdd(override?: { name: string; category?: string; store?: string }) {
    const nameToSave = (override?.name ?? parsed.name).trim();
    if (nameToSave.length === 0 || submitting) {
      return;
    }

    const match = catalog.find((entry) => entry.normalizedName === nameToSave.toLowerCase());
    const resolvedCategory =
      override?.category ??
      parsed.category ??
      selectedCategory ??
      match?.defaultCategory ??
      classifyShoppingCategory(nameToSave);
    const resolvedStore =
      override?.store ??
      parsed.store ??
      match?.defaultStore ??
      (effectiveStoreFilter !== ALL_STORES_FILTER && effectiveStoreFilter !== UNTAGGED_STORE_FILTER
        ? effectiveStoreFilter
        : undefined);

    setSubmitting(true);
    try {
      await addItem({
        name: nameToSave,
        category: resolvedCategory,
        store: resolvedStore,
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
      category:
        parsed.category ??
        selectedCategory ??
        entry.defaultCategory ??
        classifyShoppingCategory(entry.displayName),
      store: parsed.store ?? entry.defaultStore,
    });
  }

  function handleToggle(item: ShoppingItemView) {
    void toggleItem(item.id, !item.isChecked);
  }

  function handleEdit(item: ShoppingItemView) {
    if (item.id.startsWith('temp-')) {
      return;
    }
    router.push({ pathname: '/shopping-item-form', params: { itemId: item.id } });
  }

  function handleRemove(item: ShoppingItemView) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void removeItem(item.id);
  }

  function handleBumpQuantity(item: ShoppingItemView) {
    if (item.id.startsWith('temp-') || item.isChecked) {
      return;
    }
    const nextQty = bumpQuantityString(item.quantity);
    if (!nextQty) {
      handleEdit(item);
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void updateItemMutation({
      itemId: item.id as Id<'shoppingItems'>,
      quantity: nextQty,
    });
  }

  async function executeAnnounceTrip() {
    if (!flatId) return;
    const activeStore =
      effectiveStoreFilter !== ALL_STORES_FILTER && effectiveStoreFilter !== UNTAGGED_STORE_FILTER
        ? effectiveStoreFilter
        : undefined;
    const targetLabel = activeStore ? `heading to ${activeStore}` : 'going shopping';

    try {
      const res = await announceShoppingTrip({ flatId, store: activeStore });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (res.notifiedCount === 0) {
        Alert.alert('All set', 'No other active roommates to notify right now.');
      }
    } catch (err) {
      Alert.alert(
        'Shopping trip',
        extractConvexErrorMessage(err, `Could not announce ${targetLabel}.`),
      );
    }
  }

  function handleAnnounceTrip() {
    if (!flatId) return;
    if (isOffline) {
      Alert.alert('Offline', 'Reconnect before notifying your roommates.');
      return;
    }
    if (Platform.OS !== 'ios') {
      setAndroidTripSheetOpen(true);
      return;
    }
    const activeStore =
      effectiveStoreFilter !== ALL_STORES_FILTER && effectiveStoreFilter !== UNTAGGED_STORE_FILTER
        ? effectiveStoreFilter
        : undefined;

    Alert.alert(
      activeStore ? `Heading to ${activeStore}?` : 'Going shopping?',
      'Send a quick push to your roommates so they can add last-minute items before you go.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Notify flat',
          onPress: () => void executeAnnounceTrip(),
        },
      ],
    );
  }

  function handleClearChecked() {
    if (isOffline) {
      Alert.alert('Offline', 'Reconnect before clearing checked items in bulk.');
      return;
    }
    Alert.alert(
      t('shopping.clearCheckedTitle'),
      t('shopping.clearCheckedMessage', { count: allCheckedCount }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.clear'),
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

  const closedBottomOffset = Platform.OS === 'ios' ? -(insets.bottom + 8) : -12;
  const openedBottomOffset = -8;
  const canAdd = parsed.name.length > 0 && !submitting;
  const showInlineCheckout = allCheckedCount > 0 && !isInputFocused && !hasTyping;
  const useNativeGlass = Platform.OS === 'ios' && isLiquidGlassAvailable();

  const checkoutProgress = useSharedValue(showInlineCheckout ? 1 : 0);
  useEffect(() => {
    checkoutProgress.set(
      withTiming(showInlineCheckout ? 1 : 0, {
        duration: 320,
        easing: Easing.inOut(Easing.cubic),
      }),
    );
  }, [checkoutProgress, showInlineCheckout]);

  const checkoutSlotStyle = useAnimatedStyle(() => ({
    display: checkoutProgress.value < 0.02 ? 'none' : 'flex',
    width: interpolate(checkoutProgress.value, [0, 0.52], [0, 74], Extrapolation.CLAMP),
    marginLeft: interpolate(checkoutProgress.value, [0, 0.52], [0, 10], Extrapolation.CLAMP),
    opacity: interpolate(checkoutProgress.value, [0.48, 1], [0, 1], Extrapolation.CLAMP),
    transform: [
      { scale: interpolate(checkoutProgress.value, [0.48, 1], [0.72, 1], Extrapolation.CLAMP) },
    ],
  }));

  const isStoreFiltered = effectiveStoreFilter !== ALL_STORES_FILTER;
  const activeStoreLabel =
    effectiveStoreFilter === UNTAGGED_STORE_FILTER
      ? t('expenseCategories.groceries')
      : effectiveStoreFilter;

  const androidStoreOptions: AndroidMenuOption[] = [
    {
      label: t('shopping.allStores'),
      selected: effectiveStoreFilter === ALL_STORES_FILTER,
      onPress: () => setActiveStoreFilter(ALL_STORES_FILTER),
    },
    ...(hasUntaggedItems
      ? [
          {
            label: t('expenseCategories.groceries'),
            selected: effectiveStoreFilter === UNTAGGED_STORE_FILTER,
            onPress: () => setActiveStoreFilter(UNTAGGED_STORE_FILTER),
          },
        ]
      : []),
    ...availableStores.map((store) => ({
      label: store,
      selected: effectiveStoreFilter === store,
      onPress: () => setActiveStoreFilter(store),
    })),
  ];

  return (
    <ScreenShell
      title={t('shopping.title')}
      subtitle={subtitle}
      rightAction={
        Platform.OS !== 'ios' ? (
          <View className="flex-row items-center gap-3 pr-1">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Notify flat I'm going shopping"
              onPress={handleAnnounceTrip}
              hitSlop={8}
              className="p-1 active:opacity-60"
            >
              <Megaphone size={19} color={colors.accent} strokeWidth={2.1} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Catalog and prices"
              onPress={() => router.push('/shopping-prices')}
              hitSlop={8}
              className="p-1 active:opacity-60"
            >
              <Tag size={18} color={colors.ink} strokeWidth={2.1} />
            </Pressable>
            {availableStores.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  isStoreFiltered ? `Filtered by ${activeStoreLabel}` : 'Filter by store'
                }
                onPress={() => setAndroidStoreMenuOpen(true)}
                hitSlop={8}
                className="flex-row items-center gap-1 p-1 active:opacity-60"
              >
                <SlidersHorizontal
                  size={18}
                  color={isStoreFiltered ? colors.accent : colors.ink}
                  strokeWidth={2.1}
                />
                {isStoreFiltered ? (
                  <Text className="text-xs font-semibold text-accent">{activeStoreLabel}</Text>
                ) : null}
              </Pressable>
            ) : null}
          </View>
        ) : undefined
      }
    >
      {Platform.OS === 'ios' ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="tag"
            accessibilityLabel="Catalog and prices"
            onPress={() => router.push('/shopping-prices')}
          >
            Prices
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Button
            icon="megaphone"
            accessibilityLabel="Notify flat I'm going shopping"
            onPress={handleAnnounceTrip}
          >
            Going?
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Menu
            hidden={availableStores.length === 0}
            title="Filter by store"
            accessibilityLabel={
              isStoreFiltered ? `Filtered by ${activeStoreLabel}` : 'Filter by store'
            }
            tintColor={isStoreFiltered ? colors.accent : undefined}
          >
            {!isStoreFiltered ? <Stack.Toolbar.Icon sf="line.3.horizontal.decrease" /> : null}
            <Stack.Toolbar.Label>
              {isStoreFiltered ? activeStoreLabel : 'Stores'}
            </Stack.Toolbar.Label>
            <Stack.Toolbar.MenuAction
              isOn={effectiveStoreFilter === ALL_STORES_FILTER}
              onPress={() => {
                void Haptics.selectionAsync();
                setActiveStoreFilter(ALL_STORES_FILTER);
              }}
            >
              All stores
            </Stack.Toolbar.MenuAction>
            {hasUntaggedItems ? (
              <Stack.Toolbar.MenuAction
                isOn={effectiveStoreFilter === UNTAGGED_STORE_FILTER}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setActiveStoreFilter(UNTAGGED_STORE_FILTER);
                }}
              >
                Groceries
              </Stack.Toolbar.MenuAction>
            ) : null}
            {availableStores.map((store) => (
              <Stack.Toolbar.MenuAction
                key={store}
                isOn={effectiveStoreFilter === store}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setActiveStoreFilter(store);
                }}
              >
                {store}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      ) : null}

      <ScrollView
        className="flex-1 bg-canvas"
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: 20,
          gap: 18,
        }}
      >
        {isInitialLoading ? (
          <View className="items-center py-12">
            <ActivityIndicator size="large" />
          </View>
        ) : items.length === 0 ? (
          <Card className="items-center py-10">
            <View className="mb-3 h-11 w-11 items-center justify-center rounded-full bg-surface-muted">
              <ShoppingBag size={20} color={colors.inkMuted} strokeWidth={1.75} />
            </View>
            <Text className="text-base font-semibold text-ink">{t('shopping.emptyTitle')}</Text>
            <Text className="mt-1 text-center text-sm text-ink-muted">
              {t('shopping.emptySubtitle')}
            </Text>
            {frequentStaples.length > 0 ? (
              <View className="mt-5 w-full items-center">
                <Text className="mb-2 text-xs font-medium text-ink-muted">
                  {t('shopping.usuals')}
                </Text>
                <View className="flex-row flex-wrap justify-center gap-1.5">
                  {frequentStaples.slice(0, 6).map((entry) => (
                    <Chip
                      key={entry.id}
                      label={`+ ${entry.displayName}`}
                      onPress={() => handleSelectSuggestion(entry)}
                    />
                  ))}
                </View>
              </View>
            ) : null}
          </Card>
        ) : (
          <LayoutAnimationConfig skipEntering>
            {groupedUnchecked.map((group) => {
              const groupEstimate = computeEstimatedCartTotalCents(group.items);
              return (
                <Animated.View
                  key={group.category}
                  entering={ITEM_ENTERING}
                  exiting={ITEM_EXITING}
                  layout={LAYOUT_TRANSITION}
                >
                  <View className="mb-2 flex-row items-center justify-between px-1">
                    <View className="flex-row items-center gap-1.5">
                      <AisleIcon category={group.category} color={colors.inkMuted} />
                      <SectionLabel>{translateAisle(group.category)}</SectionLabel>
                    </View>
                    {groupEstimate.pricedCount > 0 ? (
                      <Text className="text-xs font-medium text-ink-muted/70 tabular-nums">
                        ~{formatCents(groupEstimate.totalCents, flatCurrency, locale)}
                      </Text>
                    ) : null}
                  </View>
                  <Card padded={false} className="overflow-hidden">
                    {group.items.map((item, idx) => (
                      <ShoppingRow
                        key={item.id}
                        item={item}
                        currency={flatCurrency}
                        locale={locale}
                        showDivider={idx > 0}
                        showStoreLabel={effectiveStoreFilter === ALL_STORES_FILTER}
                        onToggle={handleToggle}
                        onEdit={handleEdit}
                        onBumpQuantity={handleBumpQuantity}
                        onRemove={handleRemove}
                      />
                    ))}
                  </Card>
                </Animated.View>
              );
            })}

            {checkedItems.length > 0 ? (
              <Animated.View
                entering={ITEM_ENTERING}
                exiting={ITEM_EXITING}
                layout={LAYOUT_TRANSITION}
              >
                <View className="mb-2 flex-row items-center justify-between px-1">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: cartExpanded }}
                    onPress={handleToggleCartExpanded}
                    hitSlop={8}
                    className="flex-row items-center gap-1.5 active:opacity-70"
                  >
                    <Animated.View style={chevronStyle}>
                      <ChevronDown size={15} color={colors.inkMuted} strokeWidth={2.2} />
                    </Animated.View>
                    <SectionLabel>
                      {t('shopping.checkedSection', { count: checkedItems.length })}
                      {(() => {
                        const est = computeEstimatedCartTotalCents(checkedItems);
                        return est.pricedCount > 0
                          ? ` · ~${formatCents(est.totalCents, flatCurrency, locale)}`
                          : '';
                      })()}
                    </SectionLabel>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={handleClearChecked} hitSlop={8}>
                    <Text className="text-xs font-medium text-ink-muted">{t('common.clear')}</Text>
                  </Pressable>
                </View>

                {cartExpanded ? (
                  <Animated.View
                    entering={ITEM_ENTERING}
                    exiting={ITEM_EXITING}
                    layout={LAYOUT_TRANSITION}
                  >
                    <Card padded={false} className="overflow-hidden">
                      {checkedItems.map((item, idx) => (
                        <ShoppingRow
                          key={item.id}
                          item={item}
                          currency={flatCurrency}
                          locale={locale}
                          showDivider={idx > 0}
                          showStoreLabel={effectiveStoreFilter === ALL_STORES_FILTER}
                          onToggle={handleToggle}
                          onEdit={handleEdit}
                          onBumpQuantity={handleBumpQuantity}
                          onRemove={handleRemove}
                        />
                      ))}
                    </Card>
                  </Animated.View>
                ) : null}
              </Animated.View>
            ) : null}
          </LayoutAnimationConfig>
        )}

        <Animated.View style={bottomSpacerStyle} />
      </ScrollView>

      {/* Fixed bottom floating Glass quick-add bar */}
      <KeyboardStickyView
        offset={{ closed: closedBottomOffset, opened: openedBottomOffset }}
        style={{ position: 'absolute', left: 16, right: 16, bottom: 0 }}
      >
        <View
          onLayout={(event) => composerHeight.set(event.nativeEvent.layout.height)}
          className="gap-2"
        >
          {showStatusPill ? (
            <View pointerEvents="none" className="items-center">
              <Animated.View
                entering={FadeIn.duration(140)}
                exiting={FadeOut.duration(120)}
                className="max-w-full"
              >
                <GlassBar borderRadius={24}>
                  <View className="flex-row items-center gap-2 px-3.5 py-2">
                    <View
                      className={`h-2 w-2 shrink-0 rounded-full ${isOffline ? 'bg-warning' : 'bg-accent'}`}
                    />
                    <Text numberOfLines={1} className="shrink text-xs font-medium text-ink">
                      {isOffline
                        ? offlinePendingCount > 0
                          ? offlinePendingCount === 1
                            ? t('shopping.offlineSingular', { count: offlinePendingCount })
                            : t('shopping.offlinePlural', { count: offlinePendingCount })
                          : t('shopping.offlineBanner')
                        : t('shopping.offlineBanner')}
                    </Text>
                  </View>
                </GlassBar>
              </Animated.View>
            </View>
          ) : null}

          <GlassContainer spacing={10} style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
            <View className="flex-1">
              <GlassBar
                borderRadius={hasTyping || (isInputFocused && frequentStaples.length > 0) ? 22 : 28}
                interactive
              >
                {hasTyping && (suggestions.length > 0 || hasParsedDetails) ? (
                  <View className="border-b border-border/70">
                    {hasParsedDetails ? (
                      <View className="px-4 py-2">
                        <Text className="text-xs text-ink-muted">
                          <Text className="font-semibold text-ink">{parsed.name}</Text>
                          {parsed.quantity ? (
                            <Text className="font-semibold text-accent">{`, ${parsed.quantity}`}</Text>
                          ) : null}
                          {parsed.note ? `, ${parsed.note}` : ''}
                          {effectiveCategory ? `, ${translateAisle(effectiveCategory)}` : ''}
                          {effectiveStore ? (
                            <Text className="font-semibold text-ink">{` @${effectiveStore}`}</Text>
                          ) : null}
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
                            <Text className="text-xs text-ink-muted">
                              {translateAisle(entry.defaultCategory)}
                            </Text>
                          ) : null}
                        </View>
                        <View className="flex-row items-center gap-2">
                          {entry.lastPriceCents !== undefined ? (
                            <Text className="text-xs text-ink-muted tabular-nums">
                              ~{formatCents(entry.lastPriceCents, flatCurrency, locale)}
                              {entry.lastPriceStore ? ` · ${entry.lastPriceStore}` : ''}
                            </Text>
                          ) : null}
                          {entry.useCount > 0 ? (
                            <Text className="text-xs text-ink-muted tabular-nums">
                              ×{entry.useCount}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>
                    ))}
                  </View>
                ) : null}

                {hasTyping ? (
                  <View className="border-b border-border/70 py-2">
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={{ paddingHorizontal: 12, gap: 6 }}
                    >
                      {orderedCategories.map((category) => {
                        const selected = effectiveCategory === category;
                        return (
                          <Pressable
                            key={category}
                            accessibilityRole="button"
                            accessibilityLabel={category}
                            accessibilityState={{ selected }}
                            onPress={() => {
                              void Haptics.selectionAsync();
                              setSelectedCategory((prev) =>
                                prev === category ? undefined : category,
                              );
                            }}
                            className={`h-9 flex-row items-center justify-center rounded-full border active:opacity-80 ${
                              selected
                                ? 'gap-1.5 border-accent bg-accent px-3'
                                : 'w-9 border-border bg-surface/90 active:bg-surface-muted'
                            }`}
                          >
                            <AisleIcon
                              category={category}
                              size={15}
                              color={selected ? '#ffffff' : colors.ink}
                              strokeWidth={2}
                            />
                            {selected ? (
                              <Text className="text-xs font-semibold text-white">
                                {translateAisle(category)}
                              </Text>
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : isInputFocused && frequentStaples.length > 0 ? (
                  <View className="border-b border-border/70 py-2">
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={{ paddingHorizontal: 12, gap: 6 }}
                    >
                      {frequentStaples.map((entry) => (
                        <Chip
                          key={entry.id}
                          label={`+ ${entry.displayName}`}
                          onPress={() => handleSelectSuggestion(entry)}
                        />
                      ))}
                    </ScrollView>
                  </View>
                ) : null}

                <View className="flex-row items-center gap-2 py-1.5 pr-1.5 pl-4">
                  <TextInput
                    value={rawInput}
                    onChangeText={setRawInput}
                    onFocus={() => setIsInputFocused(true)}
                    onBlur={() => setIsInputFocused(false)}
                    placeholder={t('shopping.inputPlaceholder')}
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
                    <Plus
                      size={19}
                      color={canAdd ? '#ffffff' : colors.inkMuted}
                      strokeWidth={2.4}
                    />
                  </Pressable>
                </View>
              </GlassBar>
            </View>

            <Animated.View
              pointerEvents={showInlineCheckout ? 'auto' : 'none'}
              style={[{ overflow: 'hidden' }, checkoutSlotStyle]}
            >
              {useNativeGlass ? (
                <GlassView
                  glassEffectStyle="regular"
                  isInteractive
                  tintColor={colors.accent}
                  style={{ width: '100%', height: 50, borderRadius: 25, overflow: 'hidden' }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Checkout ${allCheckedCount} checked items`}
                    disabled={!showInlineCheckout}
                    onPress={handleCheckout}
                    className="h-full w-full flex-row items-center justify-center gap-1.5 active:opacity-80"
                  >
                    <Receipt size={17} color="#ffffff" strokeWidth={2.2} />
                    <Text className="text-sm font-semibold text-white tabular-nums">
                      {allCheckedCount}
                    </Text>
                  </Pressable>
                </GlassView>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Checkout ${allCheckedCount} checked items`}
                  disabled={!showInlineCheckout}
                  onPress={handleCheckout}
                  style={{
                    width: '100%',
                    height: 50,
                    borderRadius: 25,
                    backgroundColor: colors.accent,
                  }}
                  className="flex-row items-center justify-center gap-1.5 shadow-sm active:opacity-85"
                >
                  <Receipt size={17} color="#ffffff" strokeWidth={2.2} />
                  <Text className="text-sm font-semibold text-white tabular-nums">
                    {allCheckedCount}
                  </Text>
                </Pressable>
              )}
            </Animated.View>
          </GlassContainer>
        </View>
      </KeyboardStickyView>

      {Platform.OS !== 'ios' ? (
        <>
          <AndroidMenuSheet
            visible={androidStoreMenuOpen}
            title="Filter by store"
            options={androidStoreOptions}
            onClose={() => setAndroidStoreMenuOpen(false)}
          />
          <AndroidMenuSheet
            visible={androidTripSheetOpen}
            title={
              isStoreFiltered && effectiveStoreFilter !== UNTAGGED_STORE_FILTER
                ? `Heading to ${activeStoreLabel}?`
                : 'Going shopping?'
            }
            subtitle="Send a quick push to your roommates so they can add last-minute items before you go."
            options={[
              {
                label: 'Notify flat',
                selected: true,
                onPress: () => void executeAnnounceTrip(),
              },
              {
                label: 'Cancel',
                onPress: () => {},
              },
            ]}
            onClose={() => setAndroidTripSheetOpen(false)}
          />
        </>
      ) : null}
    </ScreenShell>
  );
}

function DeleteSwipeAction({
  progress,
  label,
  onPress,
}: {
  progress: SharedValue<number>;
  label: string;
  onPress: () => void;
}) {
  const iconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.35, 1], [0.2, 0.7, 1], Extrapolation.CLAMP),
    transform: [
      {
        scale: interpolate(progress.value, [0, 1], [0.72, 1], Extrapolation.CLAMP),
      },
    ],
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="w-16 items-center justify-center bg-danger active:opacity-85"
    >
      <Animated.View style={iconStyle}>
        <Trash2 size={18} color="#ffffff" strokeWidth={2} />
      </Animated.View>
    </Pressable>
  );
}

function ShoppingRow({
  item,
  currency,
  locale,
  showDivider,
  showStoreLabel,
  onToggle,
  onEdit,
  onBumpQuantity,
  onRemove,
}: {
  item: ShoppingItemView;
  currency: string;
  locale: string;
  showDivider: boolean;
  showStoreLabel: boolean;
  onToggle: (item: ShoppingItemView) => void;
  onEdit: (item: ShoppingItemView) => void;
  onBumpQuantity: (item: ShoppingItemView) => void;
  onRemove: (item: ShoppingItemView) => void;
}) {
  const swipeableRef = useRef<SwipeableMethods>(null);
  const toggleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pendingChecked, setPendingChecked] = useState<boolean | null>(null);
  const checkScale = useSharedValue(1);
  const storeLabel = showStoreLabel ? getEffectiveStore(item) : undefined;
  const canBumpQuantity = !item.isChecked && bumpQuantityString(item.quantity) !== null;

  useEffect(() => {
    return () => {
      if (toggleTimerRef.current) {
        clearTimeout(toggleTimerRef.current);
      }
    };
  }, []);

  const checkStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
  }));

  const isDisplayedChecked =
    pendingChecked !== null && pendingChecked !== item.isChecked ? pendingChecked : item.isChecked;

  function handlePressCheck() {
    if (toggleTimerRef.current) {
      clearTimeout(toggleTimerRef.current);
      toggleTimerRef.current = null;
    }

    const nextChecked = !item.isChecked;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPendingChecked(nextChecked);
    checkScale.set(
      withSequence(
        withSpring(1.18, { damping: 14, stiffness: 380 }),
        withSpring(1, { damping: 18, stiffness: 280 }),
      ),
    );

    if (nextChecked) {
      // Brief pause so the checkmark pop registers before the row glides into "In cart"
      toggleTimerRef.current = setTimeout(() => {
        toggleTimerRef.current = null;
        setPendingChecked(null);
        onToggle(item);
      }, 150);
    } else {
      setPendingChecked(null);
      onToggle(item);
    }
  }

  return (
    <Animated.View entering={ITEM_ENTERING} exiting={ITEM_EXITING} layout={LAYOUT_TRANSITION}>
      <ReanimatedSwipeable
        ref={swipeableRef}
        overshootRight={false}
        friction={2}
        rightThreshold={48}
        renderRightActions={(progress) => (
          <DeleteSwipeAction
            progress={progress}
            label={`Remove ${item.name}`}
            onPress={() => {
              swipeableRef.current?.close();
              onRemove(item);
            }}
          />
        )}
      >
        <View
          className={`flex-row items-center gap-3 bg-surface px-4 ${
            isDisplayedChecked ? 'py-2.5' : 'py-3'
          } ${showDivider ? 'border-t border-border' : ''}`}
        >
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={`Check off ${item.name}`}
            accessibilityState={{ checked: isDisplayedChecked }}
            onPress={handlePressCheck}
            hitSlop={10}
          >
            <Animated.View
              style={checkStyle}
              className={`h-6 w-6 items-center justify-center rounded-full border-2 ${
                isDisplayedChecked ? 'border-success bg-success' : 'border-ink-muted/40'
              }`}
            >
              {isDisplayedChecked ? <Check size={14} color="#ffffff" strokeWidth={2.75} /> : null}
            </Animated.View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Edit ${item.name}`}
            onPress={() => onEdit(item)}
            className="min-w-0 flex-1 flex-row items-center justify-between gap-3"
          >
            <View className="min-w-0 flex-1">
              <View className="flex-row items-center gap-2">
                <Text
                  numberOfLines={1}
                  className={`shrink font-medium ${
                    isDisplayedChecked
                      ? 'text-[15px] text-ink-muted line-through'
                      : 'text-[16px] text-ink'
                  }`}
                >
                  {item.name}
                </Text>
                {item.quantity ? (
                  isDisplayedChecked ? (
                    <Text className="text-xs font-medium text-ink-muted/70 tabular-nums">
                      {item.quantity}
                    </Text>
                  ) : canBumpQuantity ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Increase ${item.name} quantity`}
                      onPress={(e) => {
                        e.stopPropagation();
                        onBumpQuantity(item);
                      }}
                      hitSlop={6}
                      className="rounded-md bg-accent-soft/80 px-1.5 py-0.5 active:opacity-70"
                    >
                      <Text className="text-xs font-semibold text-accent tabular-nums">
                        {item.quantity}
                      </Text>
                    </Pressable>
                  ) : (
                    <Text className="text-xs font-semibold text-accent tabular-nums">
                      {item.quantity}
                    </Text>
                  )
                ) : null}
                {!isDisplayedChecked && storeLabel ? (
                  <Text numberOfLines={1} className="text-xs font-medium text-ink-muted/75">
                    {storeLabel}
                  </Text>
                ) : null}
                {item.isPendingSync ? <Badge label="Queued" tone="warning" /> : null}
              </View>
              {!isDisplayedChecked && item.note ? (
                <Text numberOfLines={1} className="mt-0.5 text-xs text-ink-muted">
                  {item.note}
                </Text>
              ) : null}
            </View>

            {item.unitPriceCents !== undefined ? (
              <Text
                className={`shrink-0 tabular-nums ${
                  isDisplayedChecked
                    ? 'text-xs font-medium text-ink-muted/70'
                    : item.priceConfirmed
                      ? 'text-sm font-semibold text-ink'
                      : 'text-sm font-medium text-ink-muted'
                }`}
              >
                {item.priceConfirmed ? '' : '~'}
                {formatCents(item.unitPriceCents, currency, locale)}
              </Text>
            ) : null}
          </Pressable>
        </View>
      </ReanimatedSwipeable>
    </Animated.View>
  );
}
