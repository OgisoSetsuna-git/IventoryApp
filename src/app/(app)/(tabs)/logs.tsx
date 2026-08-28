import { useFocusEffect } from 'expo-router';
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {ActivityIndicator, Modal,Pressable, SectionList, Text, TextInput, 
  View, 
} from 'react-native';
import { EmptyState } from '@/components/ui/empty-state';
import { PressableScale } from '@/components/ui/pressable-scale';
import { getStockLogs } from '@/lib/database';
import { onSyncComplete } from '@/lib/sync';
import { useTheme } from '@/lib/use-theme';
import type { LogType, StockLog } from '@/types';
import { formatQuantityChange, getLogTypeLabel, getNoteTypeLabel } from '@/types';

const LOG_COLORS: Record<string, string> = {
  inbound: '#0052CC',
  outbound: '#FF8B00',
  inventory: '#6554C0',
  product_change: '#5E6C84',
};
const LOG_BG: Record<string, string> = {
  inbound: '#DEEBFF',
  outbound: '#FFF0B3',
  inventory: '#EAE6FF',
  product_change: '#EBECF0',
};

const DATE_RANGES = [
  { label: '今天', days: 1 },
  { label: '7天', days: 7 },
  { label: '30天', days: 30 },
] as const;

const LOG_TYPES: LogType[] = ['inbound', 'outbound', 'inventory', 'product_change'];
const MONO = 'Nunito_700Bold';

function parseDateStr(s: string): Date {
  if (/Z$|[+-]\d{2}:\d{2}$/.test(s)) return new Date(s);
  return new Date(s.replace(' ', 'T') + 'Z');
}
function formatDate(s: string): string {
  const d = parseDateStr(s);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function formatTime(s: string): string {
  const d = parseDateStr(s);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function groupByDate(logs: StockLog[]): { title: string; data: StockLog[] }[] {
  const map = new Map<string, StockLog[]>();
  for (const log of logs) {
    const date = formatDate(log.created_at);
    const arr = map.get(date) ?? [];
    arr.push(log);
    map.set(date, arr);
  }
  return Array.from(map.entries()).map(([title, data]) => ({ title, data }));
}

function LogItem({ log }: { log: StockLog }) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const change = log.quantity_change;
  const isRevoked = !!log.revoked;
  return (
    <PressableScale onPress={() => setExpanded(!expanded)} style={{ paddingHorizontal: 16, paddingVertical: 13, backgroundColor: theme.card, opacity: isRevoked ? 0.62 : 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {/* 胶囊标签（"已撤回"用主题色适配黑暗模式，浅色下与原来几乎一致） */}
        <View style={{ borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: isRevoked ? theme.muted : (LOG_BG[log.type] ?? theme.muted), minWidth: 42, alignItems: 'center' }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: isRevoked ? theme.sub : (LOG_COLORS[log.type] ?? '#5E6C84') }}>
            {isRevoked ? '已撤回' : getLogTypeLabel(log.type as LogType)}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: theme.text }} numberOfLines={1}>{log.product_name}</Text>
          <Text style={{ fontSize: 12, color: theme.hint, marginTop: 2 }}>{formatTime(log.created_at)}</Text>
        </View>
        <Text style={{ fontWeight: '800', fontSize: 17, color: isRevoked ? theme.hint : (change > 0 ? '#00875A' : '#DE350B'), fontFamily: MONO, fontVariant: ['tabular-nums'], textDecorationLine: isRevoked ? 'line-through' : 'none' }}>
          {formatQuantityChange(change)}
        </Text>
        {expanded ? <ChevronDown size={14} color={theme.hint} /> : <ChevronRight size={14} color={theme.faint} />}
      </View>

      {expanded && (
        <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 0.5, borderTopColor: theme.divider, gap: 8 }}>
          {[
            { label: '库存变动', value: `${log.quantity_before} → ${log.quantity_after}`, mono: true },
            log.note_type ? { label: '操作类型', value: getNoteTypeLabel(log.note_type), mono: false } : null,
            log.note ? { label: '备注', value: log.note, mono: false } : null,
            log.operator_name ? { label: '操作人', value: log.operator_name, mono: false } : null,
            isRevoked ? { label: '状态', value: '已撤回（库存已恢复）', mono: false } : null,
          ].filter(Boolean).map((row) => row && (
            <View key={row.label} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 12, color: theme.hint }}>{row.label}</Text>
              <Text style={{ fontSize: 12, color: theme.text, fontWeight: '500', flex: 1, textAlign: 'right', marginLeft: 16, fontFamily: row.mono ? MONO : undefined }}>{row.value}</Text>
            </View>
          ))}
        </View>
      )}
    </PressableScale>
  );
}

export default function LogsScreen() {
  const theme = useTheme();
  const [logs, setLogs] = useState<StockLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeDays, setActiveDays] = useState(7);
  const [activeTypes, setActiveTypes] = useState<LogType[]>([]);
  const [operatorQuery, setOperatorQuery] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [showOperatorFilter, setShowOperatorFilter] = useState(false);
  const [showProductFilter, setShowProductFilter] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - activeDays + 1);
    const y = startDate.getFullYear();
    const mo = String(startDate.getMonth() + 1).padStart(2, '0');
    const d = String(startDate.getDate()).padStart(2, '0');
    const data = await getStockLogs({
      startDate: `${y}-${mo}-${d}`,
      types: activeTypes.length ? activeTypes : undefined,
      limit: 200,
    });
    setLogs(data);
    setLoading(false);
  }, [activeDays, activeTypes]);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  // 云端同步完成后自动刷新日志（登录后首屏数据自动出现）
  useEffect(() => onSyncComplete(() => { void load(); }), [load]);

  const toggleType = (t: LogType) => {
    setActiveTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  };

  const typeCounts: Record<string, number> = {};
  for (const l of logs) typeCounts[l.type] = (typeCounts[l.type] ?? 0) + 1;

  // 客户端二次筛选：操作人 / 商品
  const filtered = logs.filter((l) => {
    if (operatorQuery && !(l.operator_name ?? '').toLowerCase().includes(operatorQuery.toLowerCase())) return false;
    if (productQuery && !l.product_name.toLowerCase().includes(productQuery.toLowerCase())) return false;
    return true;
  });

  const sections = groupByDate(filtered);

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* Header */}
      <View style={{ paddingTop: 52, paddingBottom: 12, paddingHorizontal: 16, backgroundColor: theme.card, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <Text style={{ fontSize: 22, fontWeight: '700', color: theme.text, marginBottom: 12 }}>操作日志</Text>

        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          {DATE_RANGES.map(({ label, days }) => {
            const active = activeDays === days;
            return (
              <PressableScale key={days} style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, backgroundColor: active ? '#0052CC' : theme.muted }} onPress={() => setActiveDays(days)}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: active ? '#fff' : theme.sub }}>{label}</Text>
              </PressableScale>
            );
          })}
        </View>

        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {LOG_TYPES.map((t) => {
            const active = activeTypes.includes(t);
            return (
              <PressableScale key={t} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: active ? LOG_COLORS[t] : theme.border, backgroundColor: active ? LOG_COLORS[t] : theme.card }} onPress={() => toggleType(t)}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: active ? '#fff' : theme.sub }}>
                  {getLogTypeLabel(t)}{typeCounts[t] ? ` ${typeCounts[t]}` : ''}
                </Text>
              </PressableScale>
            );
          })}
        </View>

        {/* 操作人 / 商品筛选入口 */}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <PressableScale style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: operatorQuery ? '#DEEBFF' : theme.muted }} onPress={() => setShowOperatorFilter(true)}>
            <Text style={{ fontSize: 12, color: operatorQuery ? '#0052CC' : theme.sub }} numberOfLines={1}>
              {operatorQuery ? `操作人：${operatorQuery}` : '按操作人筛选'}
            </Text>
          </PressableScale>
          <PressableScale style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: productQuery ? '#EAE6FF' : theme.muted }} onPress={() => setShowProductFilter(true)}>
            <Text style={{ fontSize: 12, color: productQuery ? '#6554C0' : theme.sub }} numberOfLines={1}>
              {productQuery ? `商品：${productQuery}` : '按商品筛选'}
            </Text>
          </PressableScale>
        </View>
      </View>

      {/* 汇总条 */}
      {logs.length > 0 && (
        <View style={{ marginHorizontal: 16, marginTop: 12, backgroundColor: theme.card, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ fontSize: 12, color: theme.hint }}>近 {activeDays} 天：</Text>
          {LOG_TYPES.filter((t) => typeCounts[t]).map((t) => (
            <Text key={t} style={{ fontSize: 12, color: LOG_COLORS[t], fontWeight: '600' }}>
              {getLogTypeLabel(t)} <Text style={{ fontFamily: MONO }}>{typeCounts[t]}</Text>
            </Text>
          ))}
        </View>
      )}

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color="#0052CC" />
        </View>
      ) : sections.length > 0 ? (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <LogItem log={item} />}
          renderSectionHeader={({ section: { title } }) => (
            <View style={{ backgroundColor: theme.bg, paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 3, height: 12, borderRadius: 2, backgroundColor: '#0052CC' }} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.sub, letterSpacing: 0.5 }}>{title}</Text>
            </View>
          )}
          contentInsetAdjustmentBehavior="automatic"
          stickySectionHeadersEnabled
          ListFooterComponent={<View style={{ height: 40 }} />}
        />
      ) : (
        <EmptyState icon={ChevronRight} title="该筛选条件下暂无记录" description="切换时间范围、类型或筛选条件试试" />
      )}

      {/* 操作人筛选 Modal */}
      <Modal visible={showOperatorFilter} transparent animationType="fade" onRequestClose={() => setShowOperatorFilter(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(9,30,66,0.45)', justifyContent: 'center', paddingHorizontal: 24 }} onPress={() => setShowOperatorFilter(false)}>
          <View style={{ backgroundColor: theme.card, borderRadius: 18, padding: 20 }} onStartShouldSetResponder={() => true}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: theme.text, marginBottom: 14 }}>按操作人筛选</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.muted, borderRadius: 12, paddingHorizontal: 12, gap: 8 }}>
              <Search size={15} color={theme.hint} />
              <TextInput style={{ flex: 1, paddingVertical: 10, fontSize: 14, color: theme.text }} placeholder="输入操作人姓名..." placeholderTextColor={theme.hint} value={operatorQuery} onChangeText={setOperatorQuery} autoFocus />
              {operatorQuery.length > 0 && <Pressable onPress={() => setOperatorQuery('')} hitSlop={8}><X size={15} color={theme.hint} /></Pressable>}
            </View>
            <PressableScale style={{ marginTop: 14, backgroundColor: '#0052CC', paddingVertical: 12, borderRadius: 12, alignItems: 'center' }} onPress={() => setShowOperatorFilter(false)}>
              <Text style={{ color: '#fff', fontWeight: '700' }}>确定</Text>
            </PressableScale>
          </View>
        </Pressable>
      </Modal>

      {/* 商品筛选 Modal */}
      <Modal visible={showProductFilter} transparent animationType="fade" onRequestClose={() => setShowProductFilter(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(9,30,66,0.45)', justifyContent: 'center', paddingHorizontal: 24 }} onPress={() => setShowProductFilter(false)}>
          <View style={{ backgroundColor: theme.card, borderRadius: 18, padding: 20 }} onStartShouldSetResponder={() => true}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: theme.text, marginBottom: 14 }}>按商品筛选</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.muted, borderRadius: 12, paddingHorizontal: 12, gap: 8 }}>
              <Search size={15} color={theme.hint} />
              <TextInput style={{ flex: 1, paddingVertical: 10, fontSize: 14, color: theme.text }} placeholder="输入商品名称..." placeholderTextColor={theme.hint} value={productQuery} onChangeText={setProductQuery} autoFocus />
              {productQuery.length > 0 && <Pressable onPress={() => setProductQuery('')} hitSlop={8}><X size={15} color={theme.hint} /></Pressable>}
            </View>
            <PressableScale style={{ marginTop: 14, backgroundColor: '#6554C0', paddingVertical: 12, borderRadius: 12, alignItems: 'center' }} onPress={() => setShowProductFilter(false)}>
              <Text style={{ color: '#fff', fontWeight: '700' }}>确定</Text>
            </PressableScale>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}