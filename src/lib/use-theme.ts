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
  green:    '#00875A',  // 单价 / 正向状态
  greenBg:  '#E8F5EE',  // 成功横幅背景（浅绿）
  navBg:    '#172B4D',  // FAB / 深色导航背景
};

export const DARK = {
  bg:       '#0D1117',
  card:     '#161B22',
  muted:    '#21262D',
  text:     '#E6EDF3',   // 主文字：高对比白
  sub:      '#B0BAC8',   // 次要文字：提升至 ~7:1 on dark card
  hint:     '#8B949E',   // 辅助文字：~4.5:1
  faint:    '#6E7681',   // 装饰性文字：~3.5:1（仅用于图标/分割线）
  border:   '#30363D',
  divider:  '#21262D',
  shadow:   '#000000',
  primary:  '#4493F8',
  primaryBg:'#1C2D4A',
  green:    '#3DD68C',   // 暗色模式下更亮的绿色
  greenBg:  '#0F2A1E',   // 成功横幅背景（暗色深绿）
  navBg:    '#1C2D4A',   // FAB / 深色导航背景（暗色下偏蓝深色）
};

export type AppTheme = typeof LIGHT;

export function useTheme(): AppTheme {
  const { colorScheme } = useColorScheme();
  return colorScheme === 'dark' ? DARK : LIGHT;
}
