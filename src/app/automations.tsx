import { useMutation, useQuery } from 'convex/react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Copy, KeyRound, RefreshCw, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Button, Card, SectionLabel, SheetContainer, SheetHeader, useToast } from '@/components/ui';
import { api } from '@/convex/_generated/api';
import { extractConvexErrorMessage } from '@/features/auth/auth-errors';
import { useThemeColors } from '@/lib/theme';

const SITE_URL = (process.env.EXPO_PUBLIC_CONVEX_SITE_URL ?? '').replace(/\/$/, '');

export default function AutomationsModal() {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const { showToast } = useToast();
  const myFlat = useQuery(api.flats.getMyFlat);
  const rotateWebhookToken = useMutation(api.flats.rotateWebhookToken);
  const revokeWebhookToken = useMutation(api.flats.revokeWebhookToken);
  const [pending, setPending] = useState(false);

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
  const token = flat.webhookToken;
  const shoppingUrl = `${SITE_URL || 'https://<your-deployment>.convex.site'}/api/v1/shopping`;
  const choreUrl = `${SITE_URL || 'https://<your-deployment>.convex.site'}/api/v1/chores/complete`;

  const haSnippet = token
    ? `rest_command:\n  shared_add_item:\n    url: "${shoppingUrl}"\n    method: POST\n    headers:\n      Authorization: "Bearer ${token}"\n      Content-Type: "application/json"\n    payload: '{"name": "{{ item }}"}'`
    : '';

  async function copyText(label: string, value: string) {
    await Clipboard.setStringAsync(value);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    showToast({ message: `Copied ${label}`, tone: 'success' });
  }

  async function handleGenerateOrRotate() {
    setPending(true);
    try {
      await rotateWebhookToken({ flatId: flat.id });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast({
        message: token ? 'Generated new webhook token' : 'Webhook token created',
        tone: 'success',
      });
    } catch (err) {
      Alert.alert('Error', extractConvexErrorMessage(err, 'Could not generate token.'));
    } finally {
      setPending(false);
    }
  }

  function handleRevoke() {
    Alert.alert(
      'Disable webhook access?',
      'Existing Apple Shortcuts and Home Assistant automations will stop working immediately.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disable',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setPending(true);
              try {
                await revokeWebhookToken({ flatId: flat.id });
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                showToast({ message: 'Webhook token revoked', tone: 'neutral' });
              } catch (err) {
                Alert.alert('Error', extractConvexErrorMessage(err, 'Could not revoke token.'));
              } finally {
                setPending(false);
              }
            })();
          },
        },
      ],
    );
  }

  return (
    <SheetContainer>
      <SheetHeader title={t('modals.automations')} />

      <View className="flex-1 overflow-hidden">
        <KeyboardAwareScrollView
          className="flex-1"
          bottomOffset={24}
          contentInsetAdjustmentBehavior="automatic"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 8,
            paddingBottom: 32,
            gap: 18,
          }}
        >
          <Text className="text-sm leading-relaxed text-ink-muted">
            {t('flat.automations.intro')}
          </Text>

          {!token ? (
            <Card className="items-center gap-3 py-6">
              <View className="h-11 w-11 items-center justify-center rounded-full bg-accent-soft">
                <KeyRound size={20} color={colors.accent} strokeWidth={2} />
              </View>
              <Text className="text-base font-semibold text-ink">
                {t('flat.automations.tokenSection')}
              </Text>
              <Text className="text-center text-xs leading-relaxed text-ink-muted">
                {t('flat.automations.noToken')}
              </Text>
              <Button
                label={t('flat.automations.generateToken')}
                size="sm"
                loading={pending}
                onPress={() => void handleGenerateOrRotate()}
                className="mt-1 px-5"
              />
            </Card>
          ) : (
            <>
              <View>
                <SectionLabel className="mb-1.5 px-1">
                  {t('flat.automations.tokenSection')}
                </SectionLabel>
                <Card padded={false} className="overflow-hidden">
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void copyText('webhook token', token)}
                    className="flex-row items-center justify-between gap-3 px-4 py-3.5 active:bg-surface-muted"
                  >
                    <Text className="flex-1 font-mono text-xs text-ink" numberOfLines={1}>
                      {token}
                    </Text>
                    <Copy size={16} color={colors.accent} strokeWidth={2} />
                  </Pressable>
                </Card>
              </View>

              <View>
                <SectionLabel className="mb-1.5 px-1">
                  {t('flat.automations.endpointsSection')}
                </SectionLabel>
                <Card padded={false} className="overflow-hidden">
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void copyText('shopping URL', shoppingUrl)}
                    className="flex-row items-center justify-between gap-3 px-4 py-3 active:bg-surface-muted"
                  >
                    <View className="min-w-0 flex-1">
                      <Text className="text-sm font-medium text-ink">
                        {t('flat.automations.addShoppingDesc')}
                      </Text>
                      <Text
                        className="mt-0.5 font-mono text-[11px] text-ink-muted"
                        numberOfLines={1}
                      >
                        {shoppingUrl}
                      </Text>
                      <Text className="mt-1 font-mono text-[11px] text-ink-muted">
                        {'Body: { "name": "Oat milk" }'}
                      </Text>
                    </View>
                    <Copy size={15} color={colors.inkMuted} strokeWidth={2} />
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void copyText('chore URL', choreUrl)}
                    className="flex-row items-center justify-between gap-3 border-t border-border px-4 py-3 active:bg-surface-muted"
                  >
                    <View className="min-w-0 flex-1">
                      <Text className="text-sm font-medium text-ink">
                        {t('flat.automations.completeChoreDesc')}
                      </Text>
                      <Text
                        className="mt-0.5 font-mono text-[11px] text-ink-muted"
                        numberOfLines={1}
                      >
                        {choreUrl}
                      </Text>
                      <Text className="mt-1 font-mono text-[11px] text-ink-muted">
                        {'Body: { "title": "Take out trash" }'}
                      </Text>
                    </View>
                    <Copy size={15} color={colors.inkMuted} strokeWidth={2} />
                  </Pressable>
                </Card>
              </View>

              <View>
                <SectionLabel className="mb-1.5 px-1">Home Assistant YAML</SectionLabel>
                <Card padded={false} className="overflow-hidden">
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void copyText('Home Assistant YAML', haSnippet)}
                    className="p-4 active:bg-surface-muted"
                  >
                    <Text className="font-mono text-[11px] leading-4 text-ink-muted">
                      {haSnippet}
                    </Text>
                    <View className="mt-2.5 flex-row items-center gap-1.5">
                      <Copy size={13} color={colors.accent} strokeWidth={2} />
                      <Text className="text-xs font-semibold text-accent">Tap to copy YAML</Text>
                    </View>
                  </Pressable>
                </Card>
              </View>

              <View className="flex-row gap-2.5">
                <Button
                  label="Rotate token"
                  icon={<RefreshCw size={15} color={colors.ink} strokeWidth={2} />}
                  variant="secondary"
                  size="sm"
                  loading={pending}
                  onPress={() => void handleGenerateOrRotate()}
                  className="flex-1 py-2.5"
                />
                <Button
                  label="Disable"
                  icon={<Trash2 size={15} color={colors.danger} strokeWidth={2} />}
                  variant="destructive-outline"
                  size="sm"
                  disabled={pending}
                  onPress={handleRevoke}
                  className="flex-1 py-2.5"
                />
              </View>
            </>
          )}
        </KeyboardAwareScrollView>
      </View>
    </SheetContainer>
  );
}
