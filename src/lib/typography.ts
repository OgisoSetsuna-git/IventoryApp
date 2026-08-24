// Typography 设计 Token —— 圆润统一专业（v19）
// 数字/英文：Nunito（超圆润末端、亲和力强）；中文：系统字体兜底（iOS 苹方 / Android 思源黑体）
// 数字必须 tabular-nums 等宽对齐，避免列表视觉跳动

export const FONT = {
  regular: 'Nunito_400Regular',
  medium: 'Nunito_500Medium',
  semiBold: 'Nunito_600SemiBold',
  bold: 'Nunito_700Bold',
  extraBold: 'Nunito_800ExtraBold',
  // 历史兼容别名（直接指向同名 Nunito）
  Nunito_400Regular: 'Nunito_400Regular',
  Nunito_600SemiBold: 'Nunito_600SemiBold',
  Nunito_700Bold: 'Nunito_700Bold',
  Nunito_800ExtraBold: 'Nunito_800ExtraBold',
} as const;

export const TYPO = {
  fontSize: {
    xs: 12, sm: 14, base: 16, lg: 20, xl: 24, xxl: 32,
  },
  lineHeight: {
    tight: 1.25, normal: 1.5, relaxed: 1.6,
  },
} as const;

// 字号/字重规范（8pt 网格）
export const TYPE_SCALE = {
  h1: { fontSize: 24, fontWeight: '700' },
  h2: { fontSize: 20, fontWeight: '600' },
  body: { fontSize: 16, fontWeight: '400' },
  caption: { fontSize: 14, fontWeight: '400' },
  mini: { fontSize: 12, fontWeight: '500' },
  bigNum: { fontSize: 32, fontWeight: '700' },
  listNum: { fontSize: 18, fontWeight: '500' },
} as const;
