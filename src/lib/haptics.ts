import * as Haptics from 'expo-haptics';

const isWeb = process.env.EXPO_OS === 'web';

export type HapticType = 'light' | 'medium' | 'success' | 'warning' | 'error';

// 震动反馈（Web 端自动 no-op）
export function haptic(type: HapticType = 'light') {
  if (isWeb) return;
  try {
    switch (type) {
      case 'success':
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        break;
      case 'warning':
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        break;
      case 'error':
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        break;
      case 'medium':
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        break;
      default:
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch {
    // 忽略不支持的情况
  }
}