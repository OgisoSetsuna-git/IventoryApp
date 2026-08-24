import { View, Text, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useTheme } from '@/lib/use-theme';

export default function AboutScreen() {
  const router = useRouter();
  const theme = useTheme();

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 头部 */}
      <View style={{ paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color="#0052CC" />
        </PressableScale>
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, fontFamily: 'Nunito_700Bold' }}>关于</Text>
      </View>

      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }}>
        {/* 品牌区域 */}
        <View style={{ alignItems: 'center', paddingVertical: 48, gap: 16 }}>
          {/* App 图标 */}
          <View style={{ width: 96, height: 96, borderRadius: 24, backgroundColor: '#0052CC', alignItems: 'center', justifyContent: 'center', shadowColor: '#0052CC', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.28, shadowRadius: 20 }}>
            <Text style={{ color: '#fff', fontSize: 40, fontWeight: '800', fontFamily: 'Nunito_800ExtraBold' }}>仓</Text>
          </View>

          <Text style={{ fontSize: 26, fontWeight: '800', color: theme.text, fontFamily: 'Nunito_800ExtraBold' }}>仓管助手</Text>

          <View style={{ backgroundColor: '#DEEBFF', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 5 }}>
            <Text style={{ fontSize: 13, color: '#0052CC', fontWeight: '600', fontFamily: 'Nunito_600SemiBold' }}>版本 v1.0.0</Text>
          </View>

          <Text style={{ fontSize: 14, color: theme.sub, textAlign: 'center', paddingHorizontal: 48, lineHeight: 22 }}>
            为旭丽五交化打造的{'\n'}移动仓库管理工具，简单、高效、可靠。
          </Text>
        </View>

        {/* 技术说明 */}
        <View style={{ marginHorizontal: 16 }}>
          <View style={{ backgroundColor: theme.card, borderRadius: 16, padding: 20, gap: 10 }}>
            <Text style={{ fontSize: 13, color: theme.hint, fontWeight: '600', letterSpacing: 0.5 }}>技术说明</Text>
            {[
              ['离线优先', 'SQLite 本地存储，弱网正常使用'],
              ['云端同步', 'Supabase 加密同步，数据安全可靠'],
              ['权限控制', 'RLS 行级安全策略，最小化暴露面'],
              ['审计追踪', '数据库触发器不可绕过的变动日志'],
            ].map(([title, desc]) => (
              <View key={title} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#0052CC', marginTop: 8 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, color: theme.text, fontFamily: 'Nunito_600SemiBold' }}>{title}</Text>
                  <Text style={{ fontSize: 12, color: theme.hint, marginTop: 1 }}>{desc}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        <Text style={{ textAlign: 'center', fontSize: 11, color: theme.faint, marginTop: 32, lineHeight: 18 }}>
          © 2025 旭丽五交化 · 保留所有权利{'\n'}
          基于 Expo + React Native 构建
        </Text>
      </ScrollView>
    </View>
  );
}
