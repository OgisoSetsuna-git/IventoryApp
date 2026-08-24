// Typography 设计 Token —— 圆润统一专业（v19）
// 数字/英文：Outfit（几何圆润、Expo 体积小）；中文：系统字体兜底（iOS 苹方 / Android 思源黑体）
// 数字必须 tabular-nums 等宽对齐，避免列表视觉跳动

export const FONT = {
  regular: 'Outfit_400Regular',
  medium: 'Outfit_500Medium',
  semiBold: 'Outfit_600SemiBold',
  bold: 'Outfit_700Bold',
  extraBold: 'Outfit_800ExtraBold',
  // 数字专用（等宽场景），命名保持与历史 Nunito 引用兼容
  Nunito_400Regular: 'Outfit_400Regular',
  Nunito_600SemiBold: 'Outfit_600SemiBold',
  Nunito_700Bold: 'Outfit_700Bold',
  Nunito_800ExtraBold: 'Outfit_800ExtraBold',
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
