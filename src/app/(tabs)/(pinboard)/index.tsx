import { useMutation, useQuery } from 'convex/react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Stack, router } from 'expo-router';
import { Check, Copy, Info, Phone, Pin, Plus, StickyNote, Trash2, Wifi } from 'lucide-react-native';
import { useRef, useState } from 'react';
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

const STARTER_TEMPLATES: readonly {
  title: string;
  body: string;
  category: PinboardCategory;
}[] = [
  { title: 'Wi-Fi', body: 'Network:\nPassword:', category: 'wifi' },
  { title: 'Trash days', body: 'Restmüll:\nGelber Sack:\nPapier:', category: 'trash' },
  { title: 'Hausverwaltung', body: 'Phone:\nEmail:', category: 'contact' },
  { title: 'House info', body: '', category: 'info' },
];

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
  const { showToast } = useToast();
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
      <ScreenShell title="Pinboard">
        <TabScreenSkeleton showHero={false} rows={4} />
      </ScreenShell>
    );
  }

  if (myFlat === null) {
    return <ScreenShell title="Pinboard" />;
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
    Alert.alert(`Delete "${title}"?`, 'This note will be removed for everyone in the flat.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await removeNote({ noteId });
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              showToast({ message: `Deleted "${title}"`, tone: 'neutral' });
            } catch (err) {
              Alert.alert('Error', extractConvexErrorMessage(err, 'Could not delete note.'));
            }
          })();
        },
      },
    ]);
  }

  function openNewWithTemplate(tpl?: (typeof STARTER_TEMPLATES)[number]) {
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
      title="Pinboard"
      rightAction={
        Platform.OS !== 'ios' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add note"
            onPress={() => openNewWithTemplate()}
            hitSlop={8}
            className="flex-row items-center gap-1 px-1 py-1 active:opacity-60"
          >
            <Plus size={20} color={colors.accent} strokeWidth={2.25} />
            <Text className="text-[15px] font-semibold text-accent">Add</Text>
          </Pressable>
        ) : undefined
      }
    >
      {Platform.OS === 'ios' ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="plus"
            accessibilityLabel="Add note"
            onPress={() => openNewWithTemplate()}
          >
            Add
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
            <Text className="text-base font-semibold text-ink">Nothing pinned yet</Text>
            <Text className="mt-1 text-center text-sm text-ink-muted">
              Keep your flat&apos;s Wi-Fi password, trash pickup days, landlord contacts, or house
              notes in one place.
            </Text>
            <View className="mt-5 flex-row flex-wrap justify-center gap-2">
              {STARTER_TEMPLATES.map((tpl) => (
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
                <SectionLabel className="mb-2 px-1">Pinned</SectionLabel>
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
                  <SectionLabel className="mb-2 px-1">Notes</SectionLabel>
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
        overshootLeft={false}
        overshootRight={false}
        friction={2}
        leftThreshold={48}
        rightThreshold={48}
        renderLeftActions={() => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={note.isPinned ? `Unpin ${note.title}` : `Pin ${note.title}`}
            onPress={() => {
              swipeableRef.current?.close();
              onTogglePin();
            }}
            className="w-20 items-center justify-center bg-accent active:opacity-85"
          >
            <Pin size={18} color="#ffffff" strokeWidth={2.2} />
            <Text className="mt-0.5 text-[11px] font-semibold text-white">
              {note.isPinned ? 'Unpin' : 'Pin'}
            </Text>
          </Pressable>
        )}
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
        <Pressable
          accessibilityRole="button"
          onPress={onEdit}
          className="bg-surface p-4 active:opacity-75"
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
      </ReanimatedSwipeable>
    </Card>
  );
}
