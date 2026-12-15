import { NativeTabs } from 'expo-router/native-tabs';
import { useTranslation } from 'react-i18next';

import { useThemeColors } from '@/lib/theme';

export const unstable_settings = {
  initialRouteName: '(shopping)',
};

export default function TabsLayout() {
  const colors = useThemeColors();
  const { t } = useTranslation();

  return (
    <NativeTabs
      tintColor={colors.accent}
      indicatorColor={colors.accentSoft}
      rippleColor={colors.accentSoft}
      backgroundColor={colors.surface}
      labelVisibilityMode="labeled"
    >
      <NativeTabs.Trigger name="(shopping)">
        <NativeTabs.Trigger.Label>{t('tabs.shopping')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'cart', selected: 'cart.fill' }}
          md="shopping_cart"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(chores)">
        <NativeTabs.Trigger.Label>{t('tabs.chores')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'checklist', selected: 'checklist.checked' }}
          md="checklist"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(finances)">
        <NativeTabs.Trigger.Label>{t('tabs.finances')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'eurosign.circle', selected: 'eurosign.circle.fill' }}
          md="payments"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(pinboard)">
        <NativeTabs.Trigger.Label>{t('tabs.pinboard')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'pin', selected: 'pin.fill' }} md="push_pin" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(flat)">
        <NativeTabs.Trigger.Label>{t('tabs.flat')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
