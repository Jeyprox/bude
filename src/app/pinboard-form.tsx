import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Switch, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Card, Chip, Input, SectionLabel } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

type PinboardCategory = 'wifi' | 'trash' | 'contact' | 'info' | 'note';

const CATEGORY_OPTIONS: readonly { id: PinboardCategory; label: string }[] = [
  { id: 'wifi', label: 'Wi-Fi' },
  { id: 'trash', label: 'Trash' },
  { id: 'contact', label: 'Contact' },
  { id: 'info', label: 'Info' },
  { id: 'note', label: 'Note' },
];

export default function PinboardFormModal() {
  const colors = useThemeColors();
  const params = useLocalSearchParams<{
    noteId?: string;
    presetTitle?: string;
    presetBody?: string;
    presetCategory?: string;
  }>();

  const noteId =
    typeof params.noteId === 'string' ? (params.noteId as Id<'pinboardNotes'>) : undefined;
  const myFlat = useQuery(api.flats.getMyFlat);
  const flatId = myFlat?.flat.id;
  const notes = useQuery(api.pinboard.listNotes, flatId ? { flatId } : 'skip');

  const createNote = useMutation(api.pinboard.createNote);
  const updateNote = useMutation(api.pinboard.updateNote);
  const removeNote = useMutation(api.pinboard.removeNote);

  const existing = noteId ? notes?.find((n) => n.id === noteId) : undefined;
  const isEditing = Boolean(existing);

  const presetCategory: PinboardCategory =
    params.presetCategory === 'wifi' ||
    params.presetCategory === 'trash' ||
    params.presetCategory === 'contact' ||
    params.presetCategory === 'info' ||
    params.presetCategory === 'note'
      ? params.presetCategory
      : 'info';

  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [bodyOverride, setBodyOverride] = useState<string | null>(null);
  const [categoryOverride, setCategoryOverride] = useState<PinboardCategory | null>(null);
  const [pinnedOverride, setPinnedOverride] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (myFlat === undefined || (flatId && notes === undefined)) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (myFlat === null) {
    return null;
  }

  const title = titleOverride ?? existing?.title ?? params.presetTitle ?? '';
  const body = bodyOverride ?? existing?.body ?? params.presetBody ?? '';
  const category = categoryOverride ?? existing?.category ?? presetCategory;
  const isPinned = pinnedOverride ?? existing?.isPinned ?? true;

  const canSubmit = !pending && title.trim().length > 0 && body.trim().length > 0;

  async function handleSave() {
    if (!canSubmit || !flatId) return;
    setPending(true);
    setError(null);
    try {
      if (existing) {
        await updateNote({
          noteId: existing.id,
          title: title.trim(),
          body: body.trim(),
          category,
          isPinned,
        });
      } else {
        await createNote({
          flatId,
          title: title.trim(),
          body: body.trim(),
          category,
          isPinned,
        });
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      setError(extractConvexErrorMessage(err, 'Could not save note.'));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPending(false);
    }
  }

  function handleDelete() {
    if (!existing || pending) return;
    Alert.alert(`Delete "${existing.title}"?`, 'This note will be removed for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setPending(true);
            try {
              await removeNote({ noteId: existing.id });
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.back();
            } catch (err) {
              setError(extractConvexErrorMessage(err, 'Could not delete note.'));
              setPending(false);
            }
          })();
        },
      },
    ]);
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
          <Text className="text-2xl font-bold tracking-tight text-ink">
            {isEditing ? 'Edit note' : 'New note'}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={10}>
            <Text className="text-base font-medium text-ink-muted">Cancel</Text>
          </Pressable>
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Type</SectionLabel>
          <View className="flex-row flex-wrap gap-2">
            {CATEGORY_OPTIONS.map((option) => (
              <Chip
                key={option.id}
                label={option.label}
                selected={category === option.id}
                onPress={() => setCategoryOverride(option.id)}
              />
            ))}
          </View>
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Title</SectionLabel>
          <Input
            value={title}
            onChangeText={setTitleOverride}
            placeholder="e.g. Wi-Fi, Trash pickup, Hausverwaltung"
            editable={!pending}
            className="bg-surface"
          />
        </View>

        <View>
          <SectionLabel className="mb-1.5 px-1">Details</SectionLabel>
          <Input
            value={body}
            onChangeText={setBodyOverride}
            placeholder="Passwords, pickup schedule, phone numbers, IBAN…"
            multiline
            numberOfLines={5}
            textAlignVertical="top"
            editable={!pending}
            className="min-h-[120px] bg-surface py-3"
          />
        </View>

        <Card className="flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-[15px] font-medium text-ink">Pin to top</Text>
            <Text className="mt-0.5 text-xs text-ink-muted">
              Keep essential flat info right at the top of the board.
            </Text>
          </View>
          <Switch
            value={isPinned}
            disabled={pending}
            trackColor={{ false: colors.surfaceMuted, true: colors.accent }}
            onValueChange={setPinnedOverride}
          />
        </Card>

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        <View className="gap-2.5">
          <Button
            label={isEditing ? 'Save changes' : 'Add to pinboard'}
            loading={pending}
            disabled={!canSubmit}
            onPress={() => void handleSave()}
          />
          {isEditing ? (
            <Button
              label="Delete note"
              icon={<Trash2 size={17} color={colors.danger} strokeWidth={2} />}
              variant="danger"
              disabled={pending}
              onPress={handleDelete}
            />
          ) : null}
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
