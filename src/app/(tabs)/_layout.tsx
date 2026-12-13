import { NativeTabs } from 'expo-router/native-tabs';

import { useThemeColors } from '@/lib/theme';

export default function TabsLayout() {
  const colors = useThemeColors();

  return (
    <NativeTabs
      tintColor={colors.accent}
      indicatorColor={colors.accentSoft}
      backgroundColor={colors.surface}
      labelVisibilityMode="labeled"
    >
      <NativeTabs.Trigger name="(shopping)">
        <NativeTabs.Trigger.Label>Shopping</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'cart', selected: 'cart.fill' }}
          md="shopping_cart"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(chores)">
        <NativeTabs.Trigger.Label>Chores</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'checklist', selected: 'checklist.checked' }}
          md="checklist"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(finances)">
        <NativeTabs.Trigger.Label>Finances</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'eurosign.circle', selected: 'eurosign.circle.fill' }}
          md="payments"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(pinboard)">
        <NativeTabs.Trigger.Label>Board</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'pin', selected: 'pin.fill' }} md="push_pin" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="(flat)">
        <NativeTabs.Trigger.Label>Flat</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
