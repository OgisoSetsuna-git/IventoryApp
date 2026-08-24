import { useState, useEffect } from 'react';
import { View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { X, Sun, Moon, Smartphone, Check } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { loadThemeChoice, saveThemeChoice, type ThemeChoice } from '@/lib/theme-storage';
import { useTheme } from '@/lib/use-theme';

const THEMES: { id: ThemeChoice; label: string; desc: string; Icon: typeof Sun; color: string; bg: string }[] = [
  { id: 'system', label: '跟随系统', desc: '根据设备系统设置自动切换明暗主题', Icon: Smartphone, color: '#0052CC', bg: '#DEEBFF' },
  { id: 'light',  label: '浅色模式', desc: '始终使用浅色背景、深色文字主题',   Icon: Sun,        color: '#FF8B00', bg: '#FFF0B3' },
  { id: 'dark',   label: '深色模式', desc: '始终使用深色背景，适合暗光仓库环境', Icon: Moon,       color: '#6554C0', bg: '#EAE6FF' },
];

export default function AppearanceScreen() {
  const router = useRouter();
  const toast = useToast();
  const { setColorScheme } = useColorScheme();
  const theme = useTheme();
  const [selected, setSelected] = useState<ThemeChoice>('system');

  // 加载已保存的偏好
  useEffect(() => {
    (async () => {
      const saved = await loadThemeChoice();
      setSelected(saved);
    })();
  }, []);

  const selectTheme = async (id: ThemeChoice) => {
    setSelected(id);
    setColorScheme(id);          // 立即生效，无需重启
    await saveThemeChoice(id);   // 持久化
    const label = THEMES.find((t) => t.id === id)?.label ?? '';
    toast.show(`已切换为${label}`, 'success');
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 头部 */}
      <View style={{ paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color="#0052CC" />
        </PressableScale>
        <Moon size={20} color="#6554C0" />
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, fontFamily: 'Outfit_700Bold' }}>外观设置</Text>
      </View>

      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={{ marginTop: 20 }}>
          <Text style={{ fontSize: 12, color: theme.hint, paddingHorizontal: 16, paddingBottom: 8, fontWeight: '600', letterSpacing: 0.5 }}>主题模式</Text>
          <View style={{ borderTopWidth: 0.5, borderBottomWidth: 0.5, borderColor: theme.border }}>
            {THEMES.map((t, i) => {
              const active = selected === t.id;
              return (
                <View key={t.id}>
                  <PressableScale
                    style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card, paddingHorizontal: 16, paddingVertical: 14 }}
                    onPress={() => selectTheme(t.id)}
                  >
                    <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                      <t.Icon size={22} color={t.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 16, color: theme.text, fontFamily: 'Outfit_600SemiBold' }}>{t.label}</Text>
                      <Text style={{ fontSize: 12, color: theme.hint, marginTop: 2 }}>{t.desc}</Text>
                    </View>
                    {active && <Check size={18} color="#0052CC" />}
                  </PressableScale>
                  {i < THEMES.length - 1 && <View style={{ height: 0.5, backgroundColor: theme.divider, marginLeft: 74 }} />}
                </View>
              );
            })}
          </View>
        </View>
        <Text style={{ fontSize: 12, color: theme.hint, paddingHorizontal: 16, paddingTop: 14, lineHeight: 20 }}>
          主题切换立即生效，下次启动时自动恢复所选模式。
        </Text>
      </ScrollView>
    </View>
  );
}
