import { useColorScheme } from 'react-native';

export interface ThemeColors {
  canvas: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  ink: string;
  inkMuted: string;
  accent: string;
  accentSoft: string;
  secondary: string;
  secondarySoft: string;
  success: string;
  warning: string;
  danger: string;
}

const LIGHT_COLORS: ThemeColors = {
  canvas: '#f5f4f0',
  surface: '#ffffff',
  surfaceMuted: '#ecebe5',
  border: '#e6e4dc',
  ink: '#181916',
  inkMuted: '#696b62',
  accent: '#4f6234',
  accentSoft: '#edf1e6',
  secondary: '#c05a36',
  secondarySoft: '#faede7',
  success: '#4f6234',
  warning: '#c05a36',
  danger: '#b83a2d',
};

const DARK_COLORS: ThemeColors = {
  canvas: '#11120f',
  surface: '#1a1c18',
  surfaceMuted: '#242721',
  border: '#2c3028',
  ink: '#f3f4ef',
  inkMuted: '#94988d',
  accent: '#728d47',
  accentSoft: '#212919',
  secondary: '#dc7e5a',
  secondarySoft: '#2e1c15',
  success: '#728d47',
  warning: '#dc7e5a',
  danger: '#f07167',
};

export function useThemeColors(): ThemeColors {
  return useColorScheme() === 'dark' ? DARK_COLORS : LIGHT_COLORS;
}

const LIGHT_CATEGORY_COLORS: Record<string, string> = {
  groceries: LIGHT_COLORS.accent,
  rent: '#4a6b7c',
  utilities: '#b8832a',
  household: '#7b5e7b',
  dining: LIGHT_COLORS.secondary,
  other: LIGHT_COLORS.inkMuted,
};

const DARK_CATEGORY_COLORS: Record<string, string> = {
  groceries: DARK_COLORS.accent,
  rent: '#6c94a8',
  utilities: '#d9a44a',
  household: '#a583a5',
  dining: DARK_COLORS.secondary,
  other: DARK_COLORS.inkMuted,
};

export function useExpenseCategoryColors(): Record<string, string> {
  return useColorScheme() === 'dark' ? DARK_CATEGORY_COLORS : LIGHT_CATEGORY_COLORS;
}
