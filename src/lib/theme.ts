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
  success: string;
  warning: string;
  danger: string;
}

const LIGHT_COLORS: ThemeColors = {
  canvas: '#f4f4f1',
  surface: '#ffffff',
  surfaceMuted: '#ebebe6',
  border: '#e5e5df',
  ink: '#141615',
  inkMuted: '#656b67',
  accent: '#17594a',
  accentSoft: '#e6f2ee',
  success: '#17594a',
  warning: '#b45309',
  danger: '#c23b2b',
};

const DARK_COLORS: ThemeColors = {
  canvas: '#101110',
  surface: '#191b1a',
  surfaceMuted: '#232624',
  border: '#282c2a',
  ink: '#f2f4f3',
  inkMuted: '#8f9692',
  accent: '#38b295',
  accentSoft: '#132c26',
  success: '#38b295',
  warning: '#f59e0b',
  danger: '#f87171',
};

export function useThemeColors(): ThemeColors {
  return useColorScheme() === 'dark' ? DARK_COLORS : LIGHT_COLORS;
}
