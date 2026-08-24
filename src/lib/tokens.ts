// Design Tokens —— 工业精密风（Industrial Precision）
// 颜色 / 圆角 / 间距统一变量化，遵循 8pt 网格

export const COLORS = {
  primary: '#0052CC',
  primaryDark: '#0747A6',
  primaryLight: '#2684FF',
  primaryBg: '#DEEBFF',

  danger: '#DE350B',
  dangerBg: '#FFEBE6',
  success: '#00875A',
  successBg: '#E3FCEF',
  warning: '#FF8B00',
  warningBg: '#FFF0B3',

  background: '#F4F5F7',
  card: '#FFFFFF',
  foreground: '#172B4D',
  muted: '#6B778C',
  mutedForeground: '#97A0AF',
  border: '#DFE1E6',
} as const;

export const RADIUS = {
  sm: 6,
  md: 8,
  lg: 12,
  xl: 16,
  pill: 999,
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

// 等宽数字字体样式（库存数字、编码等）
export const MONO = {
  fontFamily: process.env.EXPO_OS === 'ios' ? 'Menlo' : 'monospace',
  fontVariant: ['tabular-nums'] as const,
} as const;

// 圆润字体 Outfit（大数字、标题、品牌展示，v19 数字体系）
export const NUNITO = {
  regular: 'Nunito_400Regular',
  semibold: 'Nunito_600SemiBold',
  bold: 'Nunito_700Bold',
  extrabold: 'Nunito_800ExtraBold',
} as const;