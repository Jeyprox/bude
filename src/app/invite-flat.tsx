import { useMutation, useQuery } from 'convex/react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Check, Copy, RefreshCw, Share2 } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Platform, Pressable, Share, Text, View } from 'react-native';

import { Button, Card, SheetContainer, SheetHeader } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

export default function InviteFlatModal() {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const myFlat = useQuery(api.flats.getMyFlat);
  const regenerateInviteCode = useMutation(api.flats.regenerateInviteCode);

  const [copied, setCopied] = useState(false);
  const [rotatingCode, setRotatingCode] = useState(false);

  if (myFlat === undefined) {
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

  const { flat } = myFlat;

  async function handleCopy() {
    await Clipboard.setStringAsync(flat.inviteCode);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleShare() {
    await Share.share({
      message: t('flat.invite.shareMessage', { name: flat.name, code: flat.inviteCode }),
    });
  }

  function handleRotateInviteCode() {
    Alert.alert(t('flat.invite.regenerateTitle'), t('flat.invite.regenerateMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('flat.invite.regenerate'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setRotatingCode(true);
            try {
              await regenerateInviteCode({ flatId: flat.id });
              setCopied(false);
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            } catch (err) {
              Alert.alert(
                t('common.error'),
                extractConvexErrorMessage(err, t('flat.invite.regenerateError')),
              );
            } finally {
              setRotatingCode(false);
            }
          })();
        },
      },
    ]);
  }

  return (
    <SheetContainer>
      <SheetHeader title={t('modals.inviteRoommate')} />

      <View className="flex-1 gap-5 px-5 pt-1 pb-safe">
        <Text className="text-center text-sm leading-relaxed text-ink-muted">
          {t('flat.invite.subtitle', { name: flat.name })}
        </Text>

        <Card padded={false} className="overflow-hidden">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copied ? 'Copied invite code' : 'Copy invite code'}
            onPress={() => void handleCopy()}
            className="items-center px-6 py-7 active:bg-surface-muted/60"
          >
            <Text
              style={{
                fontFamily: Platform.select({
                  ios: 'Menlo',
                  android: 'monospace',
                  default: 'monospace',
                }),
                fontSize: 38,
                letterSpacing: 10,
                paddingLeft: 10,
              }}
              className="font-bold text-ink"
            >
              {flat.inviteCode}
            </Text>
            <View className="mt-3 flex-row items-center gap-1.5">
              {copied ? (
                <>
                  <Check size={14} color={colors.accent} strokeWidth={2.5} />
                  <Text className="text-xs font-semibold text-accent">
                    {t('flat.invite.codeCopied')}
                  </Text>
                </>
              ) : (
                <>
                  <Copy size={13} color={colors.inkMuted} strokeWidth={2} />
                  <Text className="text-xs font-medium text-ink-muted">
                    {t('flat.invite.copyCode')}
                  </Text>
                </>
              )}
            </View>
          </Pressable>
        </Card>

        <View className="gap-2.5">
          <Button
            label={t('flat.invite.shareInvite')}
            icon={<Share2 size={17} color="#ffffff" strokeWidth={2} />}
            onPress={() => void handleShare()}
          />

          <Button
            label={t('flat.invite.regenerate')}
            icon={<RefreshCw size={15} color={colors.inkMuted} strokeWidth={2} />}
            variant="ghost"
            size="sm"
            loading={rotatingCode}
            onPress={handleRotateInviteCode}
            className="self-center"
          />
        </View>
      </View>
    </SheetContainer>
  );
}
