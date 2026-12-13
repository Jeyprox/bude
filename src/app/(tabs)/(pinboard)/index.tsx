import { useMutation, useQuery } from 'convex/react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Stack, router } from 'expo-router';
import { Check, Copy, Info, Phone, Pin, Plus, StickyNote, Trash2, Wifi } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import { ScreenShell } from '@/components/screen-shell';
import { Card, Chip, SectionLabel, TabScreenSkeleton, useToast } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useCachedQueryData } from '@/lib/query-cache';
import { useThemeColors } from '@/lib/theme';

type PinboardCategory = 'wifi' | 'trash' | 'contact' | 'info' | 'note';

interface StarterTemplate {
  title: string;
  body: string;
  category: PinboardCategory;
}

function NoteIcon({ category, color }: { category: PinboardCategory; color: string }) {
  switch (category) {
    case 'wifi':
      return <Wifi size={16} color={color} strokeWidth={2} />;
    case 'trash':
      return <Trash2 size={16} color={color} strokeWidth={2} />;
    case 'contact':
      return <Phone size={16} color={color} strokeWidth={2} />;
    case 'info':
      return <Info size={16} color={color} strokeWidth={2} />;
    default:
      return <StickyNote size={16} color={color} strokeWidth={2} />;
  }
}

export default function PinboardScreen() {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const { showToast } = useToast();

  const starterTemplates: readonly StarterTemplate[] = [
    {
      title: t('pinboard.starters.wifiTitle'),
      body: t('pinboard.starters.wifiBody'),
      category: 'wifi',
    },
    {
      title: t('pinboard.starters.trashTitle'),
      body: t('pinboard.starters.trashBody'),
      category: 'trash',
    },
    {
      title: t('pinboard.starters.landlordTitle'),
      body: t('pinboard.starters.landlordBody'),
      category: 'contact',
    },
    { title: t('pinboard.starters.houseInfoTitle'), body: '', category: 'info' },
  ];
  const liveFlat = useQuery(api.flats.getMyFlat);
  const myFlat = useCachedQueryData('flats:myFlat', liveFlat);
  const flatId = myFlat?.flat.id;
  const liveNotes = useQuery(api.pinboard.listNotes, flatId ? { flatId } : 'skip');
  const notes = useCachedQueryData(flatId ? `pinboard:notes:${flatId}` : null, liveNotes);
  const togglePin = useMutation(api.pinboard.togglePin);
  const removeNote = useMutation(api.pinboard.removeNote);

  const [copiedId, setCopiedId] = useState<Id<'pinboardNotes'> | null>(null);

  if (myFlat === undefined || notes === undefined) {
    return (
      <ScreenShell title={t('pinboard.title')}>
        <TabScreenSkeleton showHero={false} rows={4} />
      </ScreenShell>
    );
  }

  if (myFlat === null) {
    return <ScreenShell title={t('pinboard.title')} />;
  }

  const pinnedNotes = notes.filter((n) => n.isPinned);
  const regularNotes = notes.filter((n) => !n.isPinned);

  async function handleCopy(noteId: Id<'pinboardNotes'>, title: string, text: string) {
    await Clipboard.setStringAsync(text);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopiedId(noteId);
    showToast({ message: `Copied "${title}"`, tone: 'success' });
    setTimeout(() => {
      setCopiedId((prev) => (prev === noteId ? null : prev));
    }, 1800);
  }

  function handleTogglePin(noteId: Id<'pinboardNotes'>, title: string, nextPinned: boolean) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void togglePin({ noteId, isPinned: nextPinned });
    showToast({
      message: nextPinned ? `Pinned "${title}"` : `Unpinned "${title}"`,
      tone: 'neutral',
    });
  }

  function handleDeleteNote(noteId: Id<'pinboardNotes'>, title: string) {
    Alert.alert(
      t('pinboard.form.deleteConfirmTitle', { title }),
      t('pinboard.form.deleteConfirmMessage'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await removeNote({ noteId });
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                showToast({ message: t('pinboard.deletedToast', { title }), tone: 'neutral' });
              } catch (err) {
                Alert.alert(
                  t('common.error'),
                  extractConvexErrorMessage(err, t('pinboard.deleteError')),
                );
              }
            })();
          },
        },
      ],
    );
  }

  function openNewWithTemplate(tpl?: StarterTemplate) {
    router.push({
      pathname: '/pinboard-form',
      params: tpl
        ? {
            presetTitle: tpl.title,
            presetBody: tpl.body,
            presetCategory: tpl.category,
          }
        : {},
    });
  }

  return (
    <ScreenShell
      title={t('pinboard.title')}
      rightAction={
        Platform.OS !== 'ios' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('pinboard.addNote')}
            onPress={() => openNewWithTemplate()}
            hitSlop={8}
            className="flex-row items-center gap-1 px-1 py-1 active:opacity-60"
          >
            <Plus size={20} color={colors.accent} strokeWidth={2.25} />
            <Text className="text-[15px] font-semibold text-accent">{t('common.add')}</Text>
          </Pressable>
        ) : undefined
      }
    >
      {Platform.OS === 'ios' ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="plus"
            accessibilityLabel={t('pinboard.addNote')}
            onPress={() => openNewWithTemplate()}
          >
            {t('common.add')}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}

      <ScrollView
        className="flex-1 bg-canvas"
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 28, gap: 20 }}
      >
        {notes.length === 0 ? (
          <Card className="items-center py-9">
            <View className="mb-3 h-11 w-11 items-center justify-center rounded-full bg-surface-muted">
              <Pin size={20} color={colors.inkMuted} strokeWidth={1.75} />
            </View>
            <Text className="text-base font-semibold text-ink">{t('pinboard.emptyTitle')}</Text>
            <Text className="mt-1 text-center text-sm text-ink-muted">
              {t('pinboard.emptySubtitle')}
            </Text>
            <View className="mt-5 flex-row flex-wrap justify-center gap-2">
              {starterTemplates.map((tpl) => (
                <Chip
                  key={tpl.title}
                  label={`+ ${tpl.title}`}
                  onPress={() => openNewWithTemplate(tpl)}
                />
              ))}
            </View>
          </Card>
        ) : (
          <>
            {pinnedNotes.length > 0 ? (
              <View>
                <SectionLabel className="mb-2 px-1">{t('pinboard.pinned')}</SectionLabel>
                <View className="gap-3">
                  {pinnedNotes.map((note) => (
                    <NoteCard
                      key={note.id}
                      note={note}
                      copied={copiedId === note.id}
                      onCopy={() => void handleCopy(note.id, note.title, note.body)}
                      onTogglePin={() => handleTogglePin(note.id, note.title, false)}
                      onDelete={() => handleDeleteNote(note.id, note.title)}
                      onEdit={() =>
                        router.push({ pathname: '/pinboard-form', params: { noteId: note.id } })
                      }
                    />
                  ))}
                </View>
              </View>
            ) : null}

            {regularNotes.length > 0 ? (
              <View>
                {pinnedNotes.length > 0 ? (
                  <SectionLabel className="mb-2 px-1">{t('pinboard.notes')}</SectionLabel>
                ) : null}
                <View className="gap-3">
                  {regularNotes.map((note) => (
                    <NoteCard
                      key={note.id}
                      note={note}
                      copied={copiedId === note.id}
                      onCopy={() => void handleCopy(note.id, note.title, note.body)}
                      onTogglePin={() => handleTogglePin(note.id, note.title, true)}
                      onDelete={() => handleDeleteNote(note.id, note.title)}
                      onEdit={() =>
                        router.push({ pathname: '/pinboard-form', params: { noteId: note.id } })
                      }
                    />
                  ))}
                </View>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </ScreenShell>
  );
}

function NoteCard({
  note,
  copied,
  onCopy,
  onTogglePin,
  onDelete,
  onEdit,
}: {
  note: {
    id: Id<'pinboardNotes'>;
    title: string;
    body: string;
    category: PinboardCategory;
    isPinned: boolean;
  };
  copied: boolean;
  onCopy: () => void;
  onTogglePin: () => void;
  onDelete: () => void;
  onEdit: () => void;
}) {
  const colors = useThemeColors();
  const swipeableRef = useRef<SwipeableMethods>(null);

  return (
    <Card padded={false} className="overflow-hidden">
      <ReanimatedSwipeable
        ref={swipeableRef}
        overshootRight={false}
        friction={2}
        rightThreshold={48}
        renderRightActions={() => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete ${note.title}`}
            onPress={() => {
              swipeableRef.current?.close();
              onDelete();
            }}
            className="w-20 items-center justify-center bg-danger active:opacity-85"
          >
            <Trash2 size={18} color="#ffffff" strokeWidth={2.2} />
            <Text className="mt-0.5 text-[11px] font-semibold text-white">Delete</Text>
          </Pressable>
        )}
      >
        <View className="bg-surface">
          <Pressable
            accessibilityRole="button"
            onPress={onEdit}
            className="p-4 active:bg-surface-muted"
          >
            <View className="flex-row items-center justify-between gap-2">
              <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                <View
                  className={`h-8 w-8 items-center justify-center rounded-full ${
                    note.isPinned ? 'bg-accent-soft' : 'bg-surface-muted'
                  }`}
                >
                  <NoteIcon
                    category={note.category}
                    color={note.isPinned ? colors.accent : colors.inkMuted}
                  />
                </View>
                <Text className="flex-1 text-[16px] font-semibold text-ink" numberOfLines={1}>
                  {note.title}
                </Text>
              </View>

              <View className="flex-row items-center gap-1.5">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={copied ? 'Copied' : `Copy ${note.title}`}
                  onPress={(e) => {
                    e.stopPropagation();
                    onCopy();
                  }}
                  hitSlop={8}
                  className="h-8 w-8 items-center justify-center rounded-full bg-surface-muted active:opacity-70"
                >
                  {copied ? (
                    <Check size={14} color={colors.accent} strokeWidth={2.4} />
                  ) : (
                    <Copy size={14} color={colors.inkMuted} strokeWidth={2} />
                  )}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={note.isPinned ? `Unpin ${note.title}` : `Pin ${note.title}`}
                  onPress={(e) => {
                    e.stopPropagation();
                    onTogglePin();
                  }}
                  hitSlop={8}
                  className={`h-8 w-8 items-center justify-center rounded-full active:opacity-70 ${
                    note.isPinned ? 'bg-accent-soft' : 'bg-surface-muted'
                  }`}
                >
                  <Pin
                    size={14}
                    color={note.isPinned ? colors.accent : colors.inkMuted}
                    strokeWidth={2}
                  />
                </Pressable>
              </View>
            </View>

            <Text className="mt-2.5 text-[14px] leading-5 text-ink-muted">{note.body}</Text>
          </Pressable>
        </View>
      </ReanimatedSwipeable>
    </Card>
  );
}
