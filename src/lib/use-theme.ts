/**
 * 应用全局主题 hook
 * 返回与当前颜色模式（light / dark）对应的调色板，
 * 供所有使用 inline style 的页面替换硬编码色值。
 */
import { useColorScheme } from 'nativewind';

export const LIGHT = {
  bg:       '#F4F5F7',
  card:     '#FFFFFF',
  muted:    '#F0F2F5',
  text:     '#172B4D',
  sub:      '#6B778C',
  hint:     '#97A0AF',
  faint:    '#C4C9D4',
  border:   '#E4E7EC',
  divider:  '#F0F1F4',
  shadow:   '#091E42',
  primary:  '#0052CC',
  primaryBg:'#DEEBFF',
};

export const DARK = {
  bg:       '#0D1117',
  card:     '#161B22',
  muted:    '#21262D',
  text:     '#E6EDF3',
  sub:      '#8B949E',
  hint:     '#6E7681',
  faint:    '#3D444D',
  border:   '#30363D',
  divider:  '#21262D',
  shadow:   '#000000',
  primary:  '#4493F8',
  primaryBg:'#1C2D4A',
};

export type AppTheme = typeof LIGHT;

export function useTheme(): AppTheme {
  const { colorScheme } = useColorScheme();
  return colorScheme === 'dark' ? DARK : LIGHT;
}
