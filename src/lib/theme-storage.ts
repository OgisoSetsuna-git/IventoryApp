/**
 * 主题偏好持久化（跨重启）
 * - Native: 写入 expo-file-system/next File（documentDirectory）
 * - Web:    写入 localStorage
 */
import { File, Paths } from 'expo-file-system';

export type ThemeChoice = 'light' | 'dark' | 'system';

const THEME_KEY = 'theme_pref';

function getThemeFile(): File | null {
  if (process.env.EXPO_OS === 'web') return null;
  try {
    return new File(Paths.document, THEME_KEY);
  } catch {
    return null;
  }
}

export async function loadThemeChoice(): Promise<ThemeChoice> {
  try {
    if (process.env.EXPO_OS === 'web') {
      return ((localStorage.getItem(THEME_KEY) as ThemeChoice) || 'system');
    }
    const file = getThemeFile();
    if (!file || !file.exists) return 'system';
    const val = await file.text();
    return (['light', 'dark', 'system'].includes(val) ? val : 'system') as ThemeChoice;
  } catch {
    return 'system';
  }
}

export async function saveThemeChoice(choice: ThemeChoice): Promise<void> {
  try {
    if (process.env.EXPO_OS === 'web') {
      localStorage.setItem(THEME_KEY, choice);
      return;
    }
    const file = getThemeFile();
    if (!file) return;
    file.write(choice);
  } catch {
    // 非致命错误，静默忽略
  }
}
