import type { PropsWithChildren } from 'react';
import { View } from 'react-native';

export function SheetContainer({ children }: PropsWithChildren) {
  return <View className="flex-1 bg-canvas pb-safe">{children}</View>;
}
