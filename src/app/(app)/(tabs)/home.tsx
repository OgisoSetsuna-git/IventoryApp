import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { RelativePathString } from 'expo-router';
import { useFocusEffect, useRouter } from 'expo-router';
import * as ExpoTorch from 'expo-torch';
import {
  AlertTriangle, ArrowDownCircle, ArrowUpCircle, CheckCircle2,
  ChevronRight, ClipboardList, Flashlight, Inbox, Plus, ShoppingCart, X,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import OfflineBanner from '@/components/OfflineBanner';
import { EmptyState } from '@/components/ui/empty-state';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useSession } from '@/ctx';
import { getDashboardStats } from '@/lib/database';
import { haptic } from '@/lib/haptics';
import { onSyncComplete, useSyncCompleted, useSyncStatus } from '@/lib/sync';
import { useTheme } from '@/lib/use-theme';
import type { DashboardStats, StockLog } from '@/types';
import { formatQuantityChange } from '@/types';

// ---- FAB 快捷操作配置（v19 行动型首页）----
const FAB_ACTIONS = [
  {
    id: 'inbound',
    label: '入库',
    route: '/(app)/inbound',
    bg: '#0052CC',
    Icon: ArrowDownCircle,
  },
  {
    id: 'outbound',
    label: '出库',
    route: '/(app)/outbound',
    bg: '#DE350B',
    Icon: ArrowUpCircle,
  },
  {
    id: 'inventory',
    label: '盘点',
    route: '/(app)/inventory-new',
    bg: '#6554C0',
    Icon: ClipboardList,
  },
  {
    id: 'replenishment',
    label: '补货建议',
    route: '/(app)/replenishment',
    bg: '#FF8B00',
    Icon: ShoppingCart,
  },
];

// ---- 操作类型胶囊样式（浅底 + 深字）----
const LOG_TYPE_STYLES: Record<string, { bg: string; text: string; dot: string; label: string }> = {
  inbound:        { bg: '#DEEBFF', text: '#0747A6', dot: '#2684FF', label: '入库' },
  outbound:       { bg: '#FFF0B3', text: '#974F0C', dot: '#FF8B00', label: '出库' },
  inventory:      { bg: '#EAE6FF', text: '#5A2D8C', dot: '#8E63D3', label: '盘点' },
  product_change: { bg: '#E3FCEF', text: '#006644', dot: '#00875A', label: '变更' },
};

function getGreeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return '早上好';
  if (h >= 12 && h < 14) return '中午好';
  if (h >= 14 && h < 18) return '下午好';
  if (h >= 18 && h < 22) return '晚上好';
  return '夜深了';
}

function formatDate(): string {
  const d = new Date();
  const days = ['日', '一', '二', '三', '四', '五', '六'];
  return `${d.getMonth() + 1}月${d.getDate()}日 · 星期${days[d.getDay()]}`;
}

function parseTs(s: string): number {
  if (/Z$|[+-]\d{2}:\d{2}$/.test(s)) return new Date(s).getTime();
  return new Date(s.replace(' ', 'T') + 'Z').getTime();
}

function relativeTime(s: string): string {
  const ms = Date.now() - parseTs(s);
  const m = Math.floor(ms / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m}分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}小时前`;
  return `${Math.floor(h / 24)}天前`;
}

const MONO = 'Nunito_700Bold';

// 近 7 天出入库趋势聚合
function buildTrend(logs: StockLog[]): { date: string; inbound: number; outbound: number }[] {
  const days: { date: string; inbound: number; outbound: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    days.push({ date: `${d.getMonth() + 1}/${d.getDate()}`, inbound: 0, outbound: 0 });
  }
  const map = new Map(days.map((d) => [d.date, d]));
  for (const log of logs) {
    const d = new Date(parseTs(log.created_at));
    const key = `${d.getMonth() + 1}/${d.getDate()}`;
    const item = map.get(key);
    if (!item) continue;
    if (log.type === 'inbound') item.inbound += log.quantity_change;
    else if (log.type === 'outbound') item.outbound += Math.abs(log.quantity_change);
  }
  return days;
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { session, profile: userProfile } = useSession();
  const theme = useTheme();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  // 网络与同步状态来自同步引擎（NetInfo 实时监听）
  const { online, pending: pendingSync } = useSyncStatus();
  const isOffline = !online;
  const [loading, setLoading] = useState(true);
  // 手电筒（去库房时可一键照明）
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupport, setTorchSupport] = useState(true);

  // 登录后首次云端同步完成前保持加载态（避免先显示 0 再跳数据）
  const syncDone = useSyncCompleted();
  const [syncGaveUp, setSyncGaveUp] = useState(false);
  useEffect(() => { if (!online) setSyncGaveUp(true); }, [online]);
  useEffect(() => {
    const t = setTimeout(() => setSyncGaveUp(true), 5000);
    return () => clearTimeout(t);
  }, []);
  const showSpinner = loading || (online && !syncDone && !syncGaveUp);

  const username = session?.user?.email?.replace('@miaoda.com', '') ?? '仓管员';
  const initial = username.slice(0, 1).toUpperCase();

  const refresh = useCallback(async (initialLoad: boolean) => {
    if (initialLoad) setLoading(true);
    try {
      const s = await getDashboardStats();
      setStats(s);
    } finally {
      if (initialLoad) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void refresh(!stats);
  }, [refresh, stats]));

  // 同步完成（冲队列 + 云端拉取校准）后刷新仪表盘
  useEffect(() => onSyncComplete(() => { void refresh(false); }), [refresh]);

  const toggleTorch = async () => {
    if (Platform.OS === 'web' || !torchSupport) return;
    haptic('light');
    try {
      if (torchOn) {
        await ExpoTorch.setStateAsync(ExpoTorch.OFF);
        setTorchOn(false);
      } else {
        await ExpoTorch.setStateAsync(ExpoTorch.ON);
        setTorchOn(true);
      }
    } catch {
      setTorchSupport(false); // 设备无闪光灯（如模拟器），隐藏按钮
    }
  };

  const trend = stats ? buildTrend(stats.recentLogs ?? []) : [];
  const maxVal = Math.max(1, ...trend.map((d) => Math.max(d.inbound, d.outbound)));
  const [activeBar, setActiveBar] = useState<number | null>(null);
  const [fabOpen, setFabOpen] = useState(false);

  const statCards = [
    {
      label: '商品总数',
      value: stats?.totalProducts ?? 0,
      sub: '全部商品',
      color: '#fff',
      route: '/(app)/(tabs)/products' as RelativePathString,
    },
    {
      label: '库存预警',
      value: stats?.warningCount ?? 0,
      sub: '需补货',
      color: '#FFC069',
      route: '/(app)/(tabs)/products?status=warning' as RelativePathString,
    },
    {
      label: '零库存',
      value: stats?.zeroStockCount ?? 0,
      sub: '已断货',
      color: '#FF7875',
      route: '/(app)/(tabs)/products?status=zero' as RelativePathString,
    },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {isOffline && <OfflineBanner pendingCount={pendingSync} />}
      <ScrollView contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false}>

        {/* ── 渐变头部 + 几何纹理 ── */}
        <LinearGradient
          colors={['#072654', '#0D4A9C', '#0052CC']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ paddingTop: insets.top + 16, paddingBottom: 30, paddingHorizontal: 20 }}
        >
          {/* 装饰几何图形 */}
          <View
            style={{
              position: 'absolute',
              top: -30,
              right: -20,
              width: 160,
              height: 160,
              borderRadius: 80,
              backgroundColor: 'rgba(255,255,255,0.06)',
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: -40,
              left: -30,
              width: 120,
              height: 120,
              borderRadius: 60,
              backgroundColor: 'rgba(255,255,255,0.05)',
            }}
          />

          <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 13, marginBottom: 8 }}>
            {formatDate()}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 22 }}>
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 24,
                backgroundColor: 'rgba(255,255,255,0.18)',
                overflow: 'hidden',
                borderWidth: 1.5,
                borderColor: 'rgba(255,255,255,0.4)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {userProfile?.avatar_url ? (
                <Image source={{ uri: userProfile.avatar_url }} style={{ width: 48, height: 48 }} contentFit="cover" />
              ) : (
                <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>{initial}</Text>
              )}
            </View>
            <View>
              <Text style={{ color: '#fff', fontSize: 24, fontWeight: '800', fontFamily: 'Nunito_800ExtraBold' }}>{getGreeting()}，{username}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, marginTop: 2 }}>实时掌控仓库库存动态</Text>
            </View>
          </View>

          {/* 统计卡片（可点击 deep link） */}
          {showSpinner ? (
            <View style={{ paddingVertical: 20, alignItems: 'center' }}>
              <ActivityIndicator color="rgba(255,255,255,0.7)" />
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {statCards.map((chip) => (
                <PressableScale
                  key={chip.label}
                  onPress={() => router.push(chip.route)}
                  style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 14, padding: 12 }}
                >
                  <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                    {chip.label}
                  </Text>
                  <Text
                    style={{
                      color: chip.color,
                      fontSize: 28,
                      fontWeight: '800',
                      fontFamily: 'Nunito_800ExtraBold',
                    }}
                  >
                    {chip.value}
                  </Text>
                  <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11, marginTop: 4 }}>{chip.sub}</Text>
                </PressableScale>
              ))}
            </View>
          )}
        </LinearGradient>

        {/* ── 动态预警区：有异常时预警卡片置顶放大，无异常显示今日概览 ── */}
        {(stats?.zeroStockCount ?? 0) + (stats?.warningCount ?? 0) > 0 ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 18 }}>
            <PressableScale
              onPress={() => router.push('/(app)/replenishment' as RelativePathString)}
              style={{
                backgroundColor: theme.card,
                borderRadius: 18,
                padding: 16,
                borderLeftWidth: 4,
                borderLeftColor: (stats?.zeroStockCount ?? 0) > 0 ? '#DE350B' : '#FF8B00',
                shadowColor: theme.shadow,
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.08,
                shadowRadius: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: (stats?.zeroStockCount ?? 0) > 0 ? '#FFEBE6' : '#FFF0B3', alignItems: 'center', justifyContent: 'center' }}>
                  <AlertTriangle size={22} color={(stats?.zeroStockCount ?? 0) > 0 ? '#DE350B' : '#FF8B00'} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: theme.text }}>
                    {(stats?.zeroStockCount ?? 0) > 0 ? '存在断货风险，请及时补货' : '部分商品接近预警阈值'}
                  </Text>
                  <Text style={{ fontSize: 12, color: theme.hint, marginTop: 3 }}>
                    零库存 {stats?.zeroStockCount ?? 0} 项 · 预警 {stats?.warningCount ?? 0} 项，点击生成补货建议单
                  </Text>
                </View>
                <ChevronRight size={18} color={theme.hint} />
              </View>
            </PressableScale>
          </View>
        ) : (
          !showSpinner && (
            <View style={{ paddingHorizontal: 16, paddingTop: 18 }}>
              <View style={{ backgroundColor: theme.card, borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 8 }}>
                <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: '#E3FCEF', alignItems: 'center', justifyContent: 'center' }}>
                  <CheckCircle2 size={22} color="#00875A" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: theme.text }}>库存状态良好</Text>
                  <Text style={{ fontSize: 12, color: theme.hint, marginTop: 3 }}>无预警与断货商品，保持当前节奏</Text>
                </View>
              </View>
            </View>
          )
        )}

        {/* ── 近 7 天出入库趋势 ── */}
        <View style={{ paddingHorizontal: 16, paddingTop: 20 }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: theme.text, marginBottom: 14 }}>近 7 天出入库趋势</Text>
          <View
            style={{
              backgroundColor: theme.card,
              borderRadius: 18,
              padding: 16,
              shadowColor: theme.shadow,
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: 0.06,
              shadowRadius: 8,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: '#2684FF' }} />
                <Text style={{ fontSize: 12, color: theme.sub }}>入库</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: '#FF8B00' }} />
                <Text style={{ fontSize: 12, color: theme.sub }}>出库</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 4 }}>
              {trend.map((d, idx) => {
                const selected = activeBar === idx;
                const hasData = d.inbound > 0 || d.outbound > 0;
                return (
                  <PressableScale
                    key={d.date}
                    style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}
                    onPress={() => setActiveBar(selected ? null : idx)}
                  >
                    {selected && hasData && (
                      <View style={{ position: 'absolute', top: -2, alignItems: 'center', zIndex: 10 }}>
                        <View style={{ backgroundColor: theme.text, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, minWidth: 52 }}>
                          <Text style={{ color: '#fff', fontSize: 9, textAlign: 'center', fontFamily: MONO }}>
                            <Text style={{ color: '#93C5FD' }}>入 {d.inbound}</Text>{'\n'}
                            <Text style={{ color: '#FFC069' }}>出 {d.outbound}</Text>
                          </Text>
                        </View>
                      </View>
                    )}
                    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: '100%', justifyContent: 'center' }}>
                      <View style={{ width: 8, height: `${(d.inbound / maxVal) * 100}%`, backgroundColor: selected ? '#1D7AFC' : '#2684FF', borderRadius: 2 }} />
                      <View style={{ width: 8, height: `${(d.outbound / maxVal) * 100}%`, backgroundColor: selected ? '#FFA940' : '#FF8B00', borderRadius: 2 }} />
                    </View>
                    <Text style={{ fontSize: 9, color: selected ? theme.text : theme.hint, marginTop: 6, fontWeight: selected ? '700' : '400' }}>{d.date}</Text>
                  </PressableScale>
                );
              })}
            </View>
          </View>
        </View>

        {/* ── 近 7 天操作记录 ── */}
        <View style={{ paddingHorizontal: 16, paddingTop: 20, paddingBottom: insets.bottom + 24 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: theme.text }}>近 7 天操作记录</Text>
            <PressableScale
              style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
              onPress={() => router.push('/(app)/(tabs)/logs' as RelativePathString)}
            >
              <Text style={{ color: '#0052CC', fontSize: 13 }}>查看全部</Text>
              <ChevronRight size={14} color="#0052CC" />
            </PressableScale>
          </View>

          <View
            style={{
              backgroundColor: theme.card,
              borderRadius: 18,
              overflow: 'hidden',
              shadowColor: theme.shadow,
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: 0.06,
              shadowRadius: 8,
            }}
          >
            {showSpinner ? (
              <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                <ActivityIndicator color="#0052CC" />
              </View>
            ) : !stats?.recentLogs?.length ? (
              <EmptyState
                icon={Inbox}
                title="暂无操作记录"
                description="完成入库或出库后将在此显示"
                actionLabel="去入库"
                onAction={() => router.push('/(app)/inbound' as RelativePathString)}
              />
            ) : (
              stats.recentLogs.map((log, idx) => {
                const ls = LOG_TYPE_STYLES[log.type] ?? LOG_TYPE_STYLES.product_change;
                return (
                  <View key={log.id}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 }}>
                      <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: ls.dot, marginTop: 1 }} />
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 4 }}>
                          <View style={{ backgroundColor: ls.bg, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                            <Text style={{ color: ls.text, fontSize: 11, fontWeight: '600' }}>{ls.label}</Text>
                          </View>
                          <Text style={{ flex: 1, fontSize: 14, fontWeight: '500', color: theme.text }} numberOfLines={1}>
                            {log.product_name}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 12, color: theme.hint }}>
                          {relativeTime(log.created_at)}{log.operator_name ? ` · ${log.operator_name}` : ''}
                        </Text>
                      </View>
                      <Text
                        style={{
                          fontSize: 20,
                          fontWeight: '800',
                          color: log.quantity_change > 0 ? '#00875A' : '#DE350B',
                          fontFamily: 'Nunito_700Bold',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {formatQuantityChange(log.quantity_change)}
                      </Text>
                    </View>
                    {idx < stats.recentLogs.length - 1 && (
                      <View style={{ height: 0.5, backgroundColor: theme.divider, marginLeft: 35 }} />
                    )}
                  </View>
                );
              })
            )}
          </View>
        </View>
      </ScrollView>

      {/* ── FAB 悬浮操作按钮（v19 行动型首页）── */}
      <Modal visible={fabOpen} transparent animationType="fade" onRequestClose={() => setFabOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(9,30,66,0.45)' }} onPress={() => setFabOpen(false)}>
          <View style={{ position: 'absolute', right: 20, bottom: insets.bottom + 88, gap: 12, alignItems: 'flex-end' }}>
            {FAB_ACTIONS.map((action) => (
              <PressableScale
                key={action.id}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
                onPress={() => {
                  haptic('light');
                  setFabOpen(false);
                  router.push(action.route as RelativePathString);
                }}
              >
                <View style={{ backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7, shadowColor: '#091E42', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.14, shadowRadius: 8 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#172B4D' }}>{action.label}</Text>
                </View>
                <View style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: action.bg, alignItems: 'center', justifyContent: 'center', shadowColor: action.bg, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 8 }}>
                  <action.Icon size={24} color="#fff" />
                </View>
              </PressableScale>
            ))}
            {/* 关闭按钮 */}
            <PressableScale
              style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: theme.navBg, alignItems: 'center', justifyContent: 'center', shadowColor: '#091E42', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 10 }}
              onPress={() => {
                haptic('light');
                setFabOpen(false);
              }}
            >
              <X size={22} color="#fff" />
            </PressableScale>
          </View>
        </Pressable>
      </Modal>

      {/* ── 手电筒快捷按钮（库房场景一键照明，位于 FAB 上方）── */}
      {torchSupport && Platform.OS !== 'web' && (
        <PressableScale
          style={{
            position: 'absolute',
            right: 26,
            bottom: insets.bottom + 88 + 66,
            width: 46,
            height: 46,
            borderRadius: 23,
            backgroundColor: torchOn ? '#FFB800' : theme.card,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1.5,
            borderColor: torchOn ? '#FFB800' : theme.border,
            shadowColor: '#091E42',
            shadowOffset: { width: 0, height: 3 },
            shadowOpacity: torchOn ? 0.4 : 0.18,
            shadowRadius: 8,
          }}
          onPress={toggleTorch}
          accessibilityLabel={torchOn ? '关闭手电筒' : '打开手电筒'}
        >
          <Flashlight size={20} color={torchOn ? '#fff' : theme.sub} fill={torchOn ? '#fff' : 'transparent'} />
        </PressableScale>
      )}

      {/* FAB 主按钮 */}
      {!fabOpen && (
        <PressableScale
          style={{
            position: 'absolute',
            right: 20,
            bottom: insets.bottom + 88,
            width: 58,
            height: 58,
            borderRadius: 29,
            backgroundColor: '#0052CC',
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: '#0052CC',
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.4,
            shadowRadius: 12,
          }}
          onPress={() => {
            haptic('light');
            setFabOpen(true);
          }}
        >
          <Plus size={26} color="#fff" />
        </PressableScale>
      )}
    </View>
  );
}