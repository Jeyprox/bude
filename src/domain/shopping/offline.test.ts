import { describe, expect, it } from 'vitest';

import {
  applyPendingOps,
  bumpQuantityString,
  classifyShoppingCategory,
  enqueueShoppingOp,
  filterCatalogSuggestions,
  parseCurrencyAmountToCents,
  parseSmartShoppingInput,
} from './offline';
import type { CatalogEntryView, PendingShoppingOp, ShoppingItemView } from './offline';

describe('shopping offline queue & helpers', () => {
  it('coalesces toggles and removes on both server and temp offline items', () => {
    let queue: PendingShoppingOp[] = [];

    queue = enqueueShoppingOp(queue, {
      kind: 'add',
      opId: 'op-1',
      tempId: 'temp-1',
      name: 'Bananas',
      category: 'Produce',
      isChecked: false,
      queuedAt: 100,
    });

    // Toggling a temp item mutates the queued add op in place
    queue = enqueueShoppingOp(queue, {
      kind: 'toggle',
      opId: 'op-2',
      itemId: 'temp-1',
      isChecked: true,
      queuedAt: 200,
    });

    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ kind: 'add', tempId: 'temp-1', isChecked: true });

    // Removing a temp item drops it completely
    queue = enqueueShoppingOp(queue, {
      kind: 'remove',
      opId: 'op-3',
      itemId: 'temp-1',
      queuedAt: 300,
    });
    expect(queue).toHaveLength(0);

    // Server item toggles coalesce to latest state, and remove drops prior toggle
    queue = enqueueShoppingOp(queue, {
      kind: 'toggle',
      opId: 'op-4',
      itemId: 'srv-1',
      isChecked: true,
      queuedAt: 400,
    });
    queue = enqueueShoppingOp(queue, {
      kind: 'toggle',
      opId: 'op-5',
      itemId: 'srv-1',
      isChecked: false,
      queuedAt: 500,
    });
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ kind: 'toggle', itemId: 'srv-1', isChecked: false });

    queue = enqueueShoppingOp(queue, {
      kind: 'remove',
      opId: 'op-6',
      itemId: 'srv-1',
      queuedAt: 600,
    });
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ kind: 'remove', itemId: 'srv-1' });
  });

  it('merges base items with pending ops and keeps unchecked before checked', () => {
    const base: ShoppingItemView[] = [
      { id: '1', name: 'Milk', isChecked: false, createdAt: 10 },
      { id: '2', name: 'Bread', isChecked: false, createdAt: 20 },
    ];
    const ops: PendingShoppingOp[] = [
      { kind: 'toggle', opId: 't1', itemId: '2', isChecked: true, queuedAt: 30 },
      {
        kind: 'add',
        opId: 'a1',
        tempId: 'temp-3',
        name: 'Eggs',
        category: 'Dairy',
        isChecked: false,
        queuedAt: 40,
      },
    ];

    const result = applyPendingOps(base, ops);
    expect(result.map((i) => [i.id, i.isChecked, Boolean(i.isPendingSync)])).toEqual([
      ['temp-3', false, true],
      ['1', false, false],
      ['2', true, true],
    ]);
  });

  it('ranks prefix catalog matches ahead of substring matches and by useCount', () => {
    const catalog: CatalogEntryView[] = [
      { id: '1', normalizedName: 'soy milk', displayName: 'Soy Milk', useCount: 10 },
      { id: '2', normalizedName: 'milk', displayName: 'Milk', useCount: 4 },
      { id: '3', normalizedName: 'milkshake', displayName: 'Milkshake', useCount: 2 },
      { id: '4', normalizedName: 'oat milk', displayName: 'Oat Milk', useCount: 15 },
    ];

    const suggestions = filterCatalogSuggestions(catalog, 'milk', 5);
    expect(suggestions.map((s) => s.displayName)).toEqual([
      'Milk',
      'Milkshake',
      'Oat Milk',
      'Soy Milk',
      'Coconut milk',
    ]);
  });

  it('parses dot and comma decimals into exact integer cents', () => {
    expect(parseCurrencyAmountToCents('12.50')).toBe(1250);
    expect(parseCurrencyAmountToCents('12,5')).toBe(1250);
    expect(parseCurrencyAmountToCents('42')).toBe(4200);
    expect(parseCurrencyAmountToCents('0.00')).toBeNull();
    expect(parseCurrencyAmountToCents('-5')).toBeNull();
    expect(parseCurrencyAmountToCents('12.345')).toBeNull();
    expect(parseCurrencyAmountToCents('abc')).toBeNull();
  });

  it('parses natural-language shopping input with quantities, units, notes, categories, and stores', () => {
    expect(parseSmartShoppingInput('2L Oat milk')).toEqual({
      name: 'Oat milk',
      quantity: '2L',
      note: undefined,
      category: undefined,
      store: undefined,
    });
    expect(parseSmartShoppingInput('1,5 kg Potatoes')).toEqual({
      name: 'Potatoes',
      quantity: '1.5kg',
      note: undefined,
      category: undefined,
      store: undefined,
    });
    expect(parseSmartShoppingInput('Pasta 500g (whole wheat)')).toEqual({
      name: 'Pasta',
      quantity: '500g',
      note: 'whole wheat',
      category: undefined,
      store: undefined,
    });
    expect(parseSmartShoppingInput('2 Rollen Klopapier @dm')).toEqual({
      name: 'Klopapier',
      quantity: '2 Rollen',
      note: undefined,
      category: undefined,
      store: 'dm',
    });
    expect(parseSmartShoppingInput('2L Oat milk @rewe #dairy')).toEqual({
      name: 'Oat milk',
      quantity: '2L',
      note: undefined,
      category: 'Dairy & Eggs',
      store: 'REWE',
    });
    expect(parseSmartShoppingInput('6 Eggs #dairy')).toEqual({
      name: 'Eggs',
      quantity: '6',
      note: undefined,
      category: 'Dairy & Eggs',
      store: undefined,
    });
    expect(parseSmartShoppingInput('Avocados x3')).toEqual({
      name: 'Avocados',
      quantity: '3×',
      note: undefined,
      category: undefined,
      store: undefined,
    });
    // Preserves non-quantity numbers safely
    expect(parseSmartShoppingInput('7Up')).toEqual({
      name: '7Up',
      quantity: undefined,
      note: undefined,
      category: undefined,
      store: undefined,
    });
    expect(parseSmartShoppingInput('Milk 3.5%')).toEqual({
      name: 'Milk 3.5%',
      quantity: undefined,
      note: undefined,
      category: undefined,
      store: undefined,
    });
  });

  it('auto-classifies bilingual EN/DE groceries into supermarket aisles', () => {
    expect(classifyShoppingCategory('oat milk')).toBe('Dairy & Eggs');
    expect(classifyShoppingCategory('Mehl')).toBe('Pantry');
    expect(classifyShoppingCategory('Öl')).toBe('Pantry');
    expect(classifyShoppingCategory('Küchenrolle')).toBe('Household');
    expect(classifyShoppingCategory('Schwämme')).toBe('Household');
    expect(classifyShoppingCategory('Zahnpasta')).toBe('Personal care');
    expect(classifyShoppingCategory('TK Spinat')).toBe('Frozen');
    expect(classifyShoppingCategory('Kokosmilch')).toBe('Pantry');
    expect(classifyShoppingCategory('Tomaten')).toBe('Produce');
    expect(classifyShoppingCategory('Sourdough bread')).toBe('Bakery');
    expect(classifyShoppingCategory('dies')).toBeUndefined();
  });

  it('bumps integer quantities cleanly while skipping large gram/ml values', () => {
    expect(bumpQuantityString('2L')).toBe('3L');
    expect(bumpQuantityString('2 packs')).toBe('3 packs');
    expect(bumpQuantityString('2×')).toBe('3×');
    expect(bumpQuantityString('1')).toBe('2');
    expect(bumpQuantityString('500g')).toBeNull();
    expect(bumpQuantityString('1.5kg')).toBeNull();
    expect(bumpQuantityString(undefined)).toBeNull();
  });

  it('suggests built-in bilingual starter items immediately alongside flat catalog items', () => {
    const emptyFlatSuggestions = filterCatalogSuggestions([], 'hafer', 6);
    expect(emptyFlatSuggestions.some((item) => item.displayName === 'Oat milk')).toBe(true);

    const dmSuggestions = filterCatalogSuggestions([], 'klopap', 6);
    expect(dmSuggestions[0]).toMatchObject({
      displayName: 'Toilet paper',
      defaultCategory: 'Household',
      defaultStore: 'dm',
    });

    const prefixSuggestions = filterCatalogSuggestions([], 'av', 6);
    expect(prefixSuggestions[0]?.displayName).toBe('Avocados');
  });
});
