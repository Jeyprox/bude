import { useMutation, useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Pin, Tag, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Text, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import {
  Button,
  Card,
  NativeMenuPicker,
  NativeSwitch,
  SheetContainer,
  SheetHeader,
} from '@/components/ui';
import type { NativeMenuPickerOption } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

type PinboardCategory = 'wifi' | 'trash' | 'contact' | 'info' | 'note';

export default function PinboardFormModal() {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const categoryMenuOptions: readonly NativeMenuPickerOption[] = [
    { value: 'wifi', label: t('pinboardCategories.wifi') },
    { value: 'trash', label: t('pinboardCategories.trash') },
    { value: 'contact', label: t('pinboardCategories.contacts') },
    { value: 'info', label: t('pinboardCategories.house_rules') },
    { value: 'note', label: t('pinboardCategories.general') },
  ];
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
      <SheetContainer>
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" />
        </View>
      </SheetContainer>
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
    <SheetContainer>
      <SheetHeader
        title={isEditing ? t('modals.editNote') : t('modals.newNote')}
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
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 16 }}
      >
        {/* Title + Details Card */}
        <Card padded={false} className="overflow-hidden">
          <View className="px-4 py-3">
            <TextInput
              value={title}
              onChangeText={setTitleOverride}
              placeholder={t('pinboard.form.titlePlaceholder')}
              placeholderTextColor={colors.inkMuted}
              autoFocus={!isEditing}
              editable={!pending}
              style={{ paddingHorizontal: 0, paddingVertical: 2 }}
              className="text-[18px] font-medium text-ink"
            />
          </View>

          <View className="border-t border-border px-4 py-3">
            <TextInput
              value={body}
              onChangeText={setBodyOverride}
              placeholder={t('pinboard.form.bodyPlaceholder')}
              placeholderTextColor={colors.inkMuted}
              multiline
              numberOfLines={5}
              textAlignVertical="top"
              editable={!pending}
              style={{ paddingHorizontal: 0, paddingVertical: 2 }}
              className="min-h-32 text-[15px] leading-relaxed text-ink"
            />
          </View>
        </Card>

        {/* Grouped Options Card */}
        <Card padded={false} className="overflow-hidden">
          <View className="h-13 flex-row items-center justify-between px-4">
            <View className="flex-row items-center gap-2.5">
              <Tag size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">{t('common.category')}</Text>
            </View>
            <NativeMenuPicker
              title={t('common.category')}
              value={category}
              options={categoryMenuOptions}
              disabled={pending}
              onChange={(next) => setCategoryOverride(next as PinboardCategory)}
            />
          </View>

          <View className="h-13 flex-row items-center justify-between border-t border-border px-4">
            <View className="flex-row items-center gap-2.5">
              <Pin size={16} color={colors.inkMuted} strokeWidth={2} />
              <Text className="text-[15px] font-medium text-ink">
                {t('pinboard.form.pinToTop')}
              </Text>
            </View>
            <NativeSwitch value={isPinned} disabled={pending} onValueChange={setPinnedOverride} />
          </View>
        </Card>

        {error ? (
          <View className="rounded-xl bg-danger-soft px-3.5 py-2.5">
            <Text className="text-sm font-medium text-danger">{error}</Text>
          </View>
        ) : null}

        {isEditing ? (
          <Button
            label={t('common.delete')}
            icon={<Trash2 size={15} color={colors.danger} strokeWidth={2} />}
            variant="destructive-outline"
            size="sm"
            disabled={pending}
            onPress={handleDelete}
            className="py-2.5"
          />
        ) : null}
      </KeyboardAwareScrollView>
    </SheetContainer>
  );
}
