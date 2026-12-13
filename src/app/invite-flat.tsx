import { useMutation, useQuery } from 'convex/react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Check, Copy, RefreshCw, Share2 } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Share, Text, View } from 'react-native';

import { Button, Card, SheetContainer, SheetHeader } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

export default function InviteFlatModal() {
  const colors = useThemeColors();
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
      message: `Join our flat "${flat.name}" on shäred with invite code: ${flat.inviteCode}`,
    });
  }

  function handleRotateInviteCode() {
    Alert.alert(
      'Generate new invite code?',
      'The current code will stop working immediately for new roommates.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Generate',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setRotatingCode(true);
              try {
                await regenerateInviteCode({ flatId: flat.id });
                setCopied(false);
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              } catch (err) {
                Alert.alert('Error', extractConvexErrorMessage(err, 'Could not rotate code.'));
              } finally {
                setRotatingCode(false);
              }
            })();
          },
        },
      ],
    );
  }

  return (
    <SheetContainer>
      <SheetHeader title="Invite roommate" />

      <View className="flex-1 gap-5 px-5 pt-1 pb-safe">
        <Text className="text-center text-sm leading-relaxed text-ink-muted">
          Share this code so a roommate can join{' '}
          <Text className="font-semibold text-ink">{flat.name}</Text>.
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
                  <Text className="text-xs font-semibold text-accent">Copied to clipboard</Text>
                </>
              ) : (
                <>
                  <Copy size={13} color={colors.inkMuted} strokeWidth={2} />
                  <Text className="text-xs font-medium text-ink-muted">Tap code to copy</Text>
                </>
              )}
            </View>
          </Pressable>
        </Card>

        <View className="gap-2.5">
          <Button
            label="Share invite"
            icon={<Share2 size={17} color="#ffffff" strokeWidth={2} />}
            onPress={() => void handleShare()}
          />

          <Button
            label="Generate new code"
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
