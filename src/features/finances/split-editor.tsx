import { Pressable, Text, View } from 'react-native';

import { Card, Chip, Input, SectionLabel, SegmentedControl } from '@/components/ui';
import type { Id } from '@/convex/_generated/dataModel';
import {
  splitByPercentCents,
  splitBySharesCents,
  type FinanceSplitType,
} from '@/domain/finances/splits';
import { formatCents, parseCurrencyAmountToCents } from '@/domain/shopping/offline';

export interface SplitMember {
  membershipId: string;
  userId: Id<'users'>;
  name?: string;
  username: string;
}

const SPLIT_OPTIONS = [
  { value: 'equal', label: 'Equal' },
  { value: 'custom', label: 'Exact' },
  { value: 'shares', label: 'Shares' },
  { value: 'percent', label: '%' },
] as const;

export function parseNumericWeight(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  if (normalized.length === 0) return 0;
  if (!/^\d+(\.\d{1,4})?$/.test(normalized)) return -1;
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : -1;
}

export interface SplitResolution {
  valid: boolean;
  participantIds?: Id<'users'>[];
  customSplits?: { userId: Id<'users'>; shareCents: number }[];
  weightedSplits?: { userId: Id<'users'>; weight: number }[];
}

export function resolveSplitState(params: {
  splitType: FinanceSplitType;
  amountCents: number | null;
  members: readonly SplitMember[];
  excludedIds: readonly Id<'users'>[];
  customInputs: Readonly<Record<string, string>>;
  weightInputs: Readonly<Record<string, string>>;
}): SplitResolution {
  const { splitType, amountCents, members, excludedIds, customInputs, weightInputs } = params;

  if (splitType === 'equal') {
    const selectedIds = members
      .map((m) => m.userId)
      .filter((userId) => !excludedIds.includes(userId));
    return {
      valid: selectedIds.length > 0,
      participantIds: selectedIds,
    };
  }

  if (splitType === 'custom') {
    const splits = members.map((member) => {
      const raw = (customInputs[member.userId] ?? '').trim();
      const cents = raw.length === 0 ? 0 : (parseCurrencyAmountToCents(raw) ?? -1);
      return { userId: member.userId, shareCents: cents };
    });
    const invalid = splits.some((s) => s.shareCents < 0);
    const sum = splits.reduce((acc, s) => acc + Math.max(0, s.shareCents), 0);
    return {
      valid: !invalid && amountCents !== null && sum === amountCents,
      customSplits: splits.filter((s) => s.shareCents > 0),
    };
  }

  const weights = members.map((member) => ({
    userId: member.userId,
    weight: parseNumericWeight(weightInputs[member.userId] ?? ''),
  }));
  const invalid = weights.some((w) => w.weight < 0);
  const totalWeight = weights.reduce((acc, w) => acc + Math.max(0, w.weight), 0);
  const valid =
    !invalid && (splitType === 'shares' ? totalWeight > 0 : Math.abs(totalWeight - 100) <= 0.01);

  return {
    valid,
    weightedSplits: weights.filter((w) => w.weight > 0),
  };
}

export function SplitEditor({
  splitType,
  onChangeSplitType,
  amountCents,
  currency,
  members,
  myUserId,
  excludedIds,
  onToggleParticipant,
  onSelectAllParticipants,
  customInputs,
  onChangeCustomInput,
  weightInputs,
  onChangeWeightInput,
  disabled,
}: {
  splitType: FinanceSplitType;
  onChangeSplitType: (next: FinanceSplitType) => void;
  amountCents: number | null;
  currency: string;
  members: readonly SplitMember[];
  myUserId: Id<'users'>;
  excludedIds: readonly Id<'users'>[];
  onToggleParticipant: (userId: Id<'users'>) => void;
  onSelectAllParticipants: () => void;
  customInputs: Readonly<Record<string, string>>;
  onChangeCustomInput: (userId: Id<'users'>, value: string) => void;
  weightInputs: Readonly<Record<string, string>>;
  onChangeWeightInput: (userId: Id<'users'>, value: string) => void;
  disabled?: boolean;
}) {
  const selectedIds = members
    .map((m) => m.userId)
    .filter((userId) => !excludedIds.includes(userId));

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

  return (
    <View>
      <View className="mb-1.5 flex-row items-center justify-between px-1">
        <SectionLabel>Split</SectionLabel>
        {splitType === 'equal' && excludedIds.length > 0 ? (
          <Pressable accessibilityRole="button" onPress={onSelectAllParticipants} hitSlop={8}>
            <Text className="text-xs font-medium text-accent">Select all</Text>
          </Pressable>
        ) : null}
      </View>

      <SegmentedControl options={SPLIT_OPTIONS} value={splitType} onChange={onChangeSplitType} />

      {splitType === 'equal' ? (
        <View className="mt-3 gap-2">
          <View className="flex-row flex-wrap gap-2">
            {members.map((member) => (
              <Chip
                key={member.membershipId}
                label={member.userId === myUserId ? 'You' : (member.name ?? `@${member.username}`)}
                selected={selectedIds.includes(member.userId)}
                onPress={() => onToggleParticipant(member.userId)}
              />
            ))}
          </View>
          <Text className="px-1 text-xs text-ink-muted">
            {selectedIds.length === 0
              ? 'Select at least one roommate.'
              : perPersonCents !== null
                ? `Approx. ${formatCents(perPersonCents, currency)} each across ${selectedIds.length} ${selectedIds.length === 1 ? 'person' : 'people'}. Tap to exclude anyone.`
                : 'Tap roommates to include or exclude them.'}
          </Text>
        </View>
      ) : splitType === 'custom' ? (
        <View className="mt-3 gap-2">
          <Card padded={false} className="px-4 py-1">
            {members.map((member, idx) => (
              <View
                key={member.membershipId}
                className={`flex-row items-center justify-between gap-3 py-2.5 ${
                  idx > 0 ? 'border-t border-border' : ''
                }`}
              >
                <Text className="flex-1 text-[15px] font-medium text-ink">
                  {member.userId === myUserId ? 'You' : (member.name ?? `@${member.username}`)}
                </Text>
                <Input
                  value={customInputs[member.userId] ?? ''}
                  onChangeText={(text) => onChangeCustomInput(member.userId, text)}
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                  editable={!disabled}
                  className="w-28 py-2 text-right text-[14px] font-semibold"
                />
              </View>
            ))}
          </Card>

          {customDiffCents !== null ? (
            <Text
              className={`px-1 text-xs font-medium ${
                customDiffCents === 0
                  ? 'text-accent'
                  : customDiffCents > 0
                    ? 'text-warning'
                    : 'text-danger'
              }`}
            >
              {customDiffCents === 0
                ? 'Exact match'
                : customDiffCents > 0
                  ? `${formatCents(customDiffCents, currency)} left to assign`
                  : `${formatCents(-customDiffCents, currency)} over total`}
            </Text>
          ) : null}
        </View>
      ) : (
        <View className="mt-3 gap-2">
          <Card padded={false} className="px-4 py-1">
            {members.map((member, idx) => {
              const previewCents = previewMap.get(member.userId);
              return (
                <View
                  key={member.membershipId}
                  className={`flex-row items-center justify-between gap-3 py-2.5 ${
                    idx > 0 ? 'border-t border-border' : ''
                  }`}
                >
                  <View className="flex-1">
                    <Text className="text-[15px] font-medium text-ink">
                      {member.userId === myUserId ? 'You' : (member.name ?? `@${member.username}`)}
                    </Text>
                    {previewCents !== undefined ? (
                      <Text className="text-xs text-ink-muted tabular-nums">
                        {formatCents(previewCents, currency)}
                      </Text>
                    ) : null}
                  </View>
                  <Input
                    value={weightInputs[member.userId] ?? ''}
                    onChangeText={(text) => onChangeWeightInput(member.userId, text)}
                    placeholder={splitType === 'shares' ? '0' : '0%'}
                    keyboardType="decimal-pad"
                    editable={!disabled}
                    className="w-24 py-2 text-right text-[14px] font-semibold"
                  />
                </View>
              );
            })}
          </Card>

          <Text
            className={`px-1 text-xs font-medium ${
              splitType === 'shares'
                ? 'text-ink-muted'
                : Math.abs(totalWeight - 100) <= 0.01
                  ? 'text-accent'
                  : totalWeight < 100
                    ? 'text-warning'
                    : 'text-danger'
            }`}
          >
            {splitType === 'shares'
              ? 'Use weights like 1, 2, or room m². Leave 0 to exclude someone.'
              : Math.abs(totalWeight - 100) <= 0.01
                ? '100%, exact match'
                : totalWeight < 100
                  ? `${(100 - totalWeight).toFixed(1).replace(/\.0$/, '')}% left to assign`
                  : `${(totalWeight - 100).toFixed(1).replace(/\.0$/, '')}% over 100%`}
          </Text>
        </View>
      )}
    </View>
  );
}
