import { useState } from 'react';
import { View, Text, Switch, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { X, Bell } from 'lucide-react-native';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { useTheme } from '@/lib/use-theme';

const NOTIF_ITEMS = [
  { id: 'inbound',   label: '入库提醒',   desc: '商品入库时发送通知' },
  { id: 'outbound',  label: '出库提醒',   desc: '商品出库时发送通知' },
  { id: 'inventory', label: '盘点提醒',   desc: '发起盘点时发送通知' },
  { id: 'warning',   label: '低库存预警', desc: '库存低于预警值时提醒' },
  { id: 'system',    label: '系统通知',   desc: '版本更新等系统级消息' },
] as const;

export default function NotificationsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const toast = useToast();
  const [enabled, setEnabled] = useState<Record<string, boolean>>({
    inbound: true, outbound: true, inventory: false, warning: true, system: true,
  });

  const toggle = (id: string, val: boolean) => {
    setEnabled((prev) => ({ ...prev, [id]: val }));
    toast.show(val ? '已开启通知' : '已关闭通知', 'info');
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 头部 */}
      <View style={{ paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color="#0052CC" />
        </PressableScale>
        <Bell size={20} color="#0052CC" />
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, fontFamily: 'Nunito_700Bold' }}>消息通知</Text>
      </View>

      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={{ marginTop: 20 }}>
          <Text style={{ fontSize: 12, color: theme.hint, paddingHorizontal: 16, paddingBottom: 8, fontWeight: '600', letterSpacing: 0.5 }}>通知类型</Text>
          <View style={{ borderTopWidth: 0.5, borderBottomWidth: 0.5, borderColor: theme.border }}>
            {NOTIF_ITEMS.map((item, i) => (
              <View key={item.id}>
                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card, paddingHorizontal: 16, paddingVertical: 14 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, color: theme.text, fontFamily: 'Nunito_600SemiBold' }}>{item.label}</Text>
                    <Text style={{ fontSize: 12, color: theme.hint, marginTop: 2 }}>{item.desc}</Text>
                  </View>
                  <Switch
                    value={enabled[item.id] ?? false}
                    onValueChange={(v) => toggle(item.id, v)}
                    trackColor={{ false: '#DFE1E6', true: '#0052CC' }}
                    thumbColor="#fff"
                  />
                </View>
                {i < NOTIF_ITEMS.length - 1 && <View style={{ height: 0.5, backgroundColor: theme.divider, marginLeft: 16 }} />}
              </View>
            ))}
          </View>
        </View>
        <Text style={{ fontSize: 12, color: theme.hint, paddingHorizontal: 16, paddingTop: 14, lineHeight: 20 }}>
          部分通知功能需要在系统设置中允许应用发送推送通知。
        </Text>
      </ScrollView>
    </View>
  );
}
