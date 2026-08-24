import { useState, useCallback } from 'react';
import {
  View, Text, TextInput, Pressable, FlatList, ActivityIndicator,
} from 'react-native';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, X, ChevronDown, Zap } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSession } from '@/ctx';
import { supabase } from '@/client/supabase';
import {
  getInventorySession, getInventoryItems, updateInventoryItem, confirmInventorySession,
  undoInventoryConfirm,
} from '@/lib/database';
import type { InventorySession, InventoryItem } from '@/types';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { haptic } from '@/lib/haptics';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useTheme } from '@/lib/use-theme';

const REASONS = ['正常损耗', '遗失', '录入错误', '其他'];
const MONO = process.env.EXPO_OS === 'ios' ? 'Menlo' : 'monospace';

function InventoryItemRow({
  item,
  onUpdate,
}: {
  item: InventoryItem;
  onUpdate: (id: string, actual: number, reason?: string, note?: string) => void;
}) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [actual, setActual] = useState(String(item.actual_stock ?? item.book_stock));
  const [reason, setReason] = useState(item.reason ?? '');
  const [note, setNote] = useState(item.note ?? '');
  const actualNum = Number(actual) || 0;
  const diff = actualNum - item.book_stock;
  const done = item.status === 'completed';

  const handleSave = () => {
    onUpdate(item.id, actualNum, reason || undefined, note || undefined);
    setExpanded(false);
  };

  const diffColor = diff === 0 ? '#6B778C' : diff > 0 ? '#00875A' : '#DE350B';
  const diffBg = diff === 0 ? '#F0F2F5' : diff > 0 ? '#E3FCEF' : '#FFEBE6';
  const diffText = diff === 0 ? '一致' : `${diff > 0 ? '+' : ''}${diff}`;

  return (
    <Pressable
      onPress={() => !done && setExpanded(!expanded)}
      style={{ backgroundColor: theme.card, borderBottomWidth: 0.5, borderBottomColor: theme.divider, opacity: done ? 0.6 : 1 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}>
        <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: done ? '#00875A' : '#C4C9D4', backgroundColor: done ? '#00875A' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {done && <Check size={14} color="#fff" />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: theme.text }} numberOfLines={1}>{item.product_name}</Text>
          <Text style={{ fontSize: 11, color: theme.hint, marginTop: 2 }}>
            账面 <Text style={{ fontWeight: '700', color: theme.text, fontFamily: MONO }}>{item.book_stock}</Text>
            {item.actual_stock !== null && (
              <> · 实盘 <Text style={{ fontWeight: '700', color: theme.text, fontFamily: MONO }}>{item.actual_stock}</Text></>
            )}
          </Text>
        </View>
        {item.actual_stock !== null && (
          <View style={{ backgroundColor: diffBg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: diffColor, fontFamily: MONO }}>{diffText}</Text>
          </View>
        )}
        {!done && (
          <ChevronDown size={16} color={theme.hint} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} />
        )}
      </View>

      {expanded && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 16, paddingTop: 4, borderTopWidth: 0.5, borderTopColor: theme.divider }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.hint, width: 56 }}>实盘数量</Text>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: theme.muted, borderRadius: 12, paddingHorizontal: 8 }}>
              <PressableScale style={{ paddingVertical: 10 }} onPress={() => setActual(String(Math.max(0, actualNum - 1)))}>
                <Text style={{ color: '#0052CC', fontWeight: '700', fontSize: 18, paddingHorizontal: 4 }}>−</Text>
              </PressableScale>
              <TextInput style={{ flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800', color: theme.text, paddingVertical: 8, fontFamily: MONO, fontVariant: ['tabular-nums'] }} value={actual} onChangeText={setActual} keyboardType="number-pad" />
              <PressableScale style={{ paddingVertical: 10 }} onPress={() => setActual(String(actualNum + 1))}>
                <Text style={{ color: '#0052CC', fontWeight: '700', fontSize: 18, paddingHorizontal: 4 }}>+</Text>
              </PressableScale>
            </View>
            {diff !== 0 && (
              <View style={{ backgroundColor: diffBg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: diffColor, fontFamily: MONO }}>{diff > 0 ? '+' : ''}{diff}</Text>
              </View>
            )}
          </View>

          {diff !== 0 && (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                {REASONS.map((r) => {
                  const active = reason === r;
                  return (
                    <PressableScale key={r} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, backgroundColor: active ? '#0052CC' : '#F0F2F5' }} onPress={() => setReason(active ? '' : r)}>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: active ? '#fff' : '#6B778C' }}>{r}</Text>
                    </PressableScale>
                  );
                })}
              </View>
              <TextInput style={{ backgroundColor: theme.muted, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13, color: theme.text, marginBottom: 12 }} placeholder="备注说明（可选）" placeholderTextColor={theme.hint} value={note} onChangeText={setNote} />
            </>
          )}

          <PressableScale style={{ backgroundColor: '#0052CC', paddingVertical: 11, borderRadius: 12, alignItems: 'center' }} onPress={handleSave}>
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 14 }}>确认此项</Text>
          </PressableScale>
        </View>
      )}
    </Pressable>
  );
}

export default function InventoryCheckScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession();
  const [sessionData, setSessionData] = useState<InventorySession | null>(null);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const reload = async () => {
    if (!id) return;
    const [s, its] = await Promise.all([getInventorySession(id), getInventoryItems(id)]);
    setSessionData(s);
    setItems(its);
    setLoading(false);
  };

  useFocusEffect(useCallback(() => {
    setLoading(true);
    reload();
  }, [id]));

  const handleUpdate = async (itemId: string, actual: number, reason?: string, note?: string) => {
    await updateInventoryItem(itemId, actual, reason, note);
    haptic('light');
    setItems((prev) =>
      prev.map((it) => it.id === itemId ? { ...it, actual_stock: actual, difference: actual - it.book_stock, reason: reason ?? null, note: note ?? null, status: 'completed' } : it)
    );
  };

  // 一键确认所有与账面一致的商品
  const handleConfirmAllMatch = async () => {
    const targets = items.filter((i) => i.status !== 'completed');
    for (const it of targets) {
      await updateInventoryItem(it.id, it.book_stock, undefined, undefined);
    }
    haptic('success');
    toast.show(`已批量确认 ${targets.length} 项`, 'success');
    setItems((prev) => prev.map((it) => (it.status !== 'completed' ? { ...it, actual_stock: it.book_stock, difference: 0, status: 'completed' } : it)));
  };

  const handleConfirm = async () => {
    if (!id || !session?.user) return;
    setConfirming(true);
    try {
      const { data: prof } = await supabase.from('profiles').select('username').eq('id', session.user.id).single();
      const name = prof?.username ?? session.user.email?.replace('@miaoda.com', '') ?? '操作员';
      const logIds = await confirmInventorySession(id, session.user.id, name);
      haptic('success');
      toast.showWithAction('盘点完成，库存已调整', 'success', {
        label: '撤回',
        onPress: async () => {
          try {
            await undoInventoryConfirm(id, logIds);
            haptic('success');
            toast.show('已撤回，库存恢复至盘点前', 'info');
          } catch {
            toast.show('撤回失败，请稍后重试', 'error');
          }
        },
      });
      router.replace('/(app)/(tabs)/home' as any);
    } finally {
      setConfirming(false);
      setShowConfirm(false);
    }
  };

  const completedCount = items.filter((i) => i.status === 'completed').length;
  const diffCount = items.filter((i) => i.actual_stock !== null && i.difference !== 0).length;
  const progress = items.length > 0 ? completedCount / items.length : 0;
  const allDone = completedCount === items.length;

  if (loading) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg }}><ActivityIndicator color="#0052CC" size="large" /></View>;
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* Header + 进度条 */}
      <View style={{ paddingTop: 56, paddingBottom: 14, paddingHorizontal: 16, backgroundColor: theme.card, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
            <X size={18} color="#0052CC" />
          </PressableScale>
          <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, flex: 1 }}>库存盘点</Text>
          <Text style={{ fontSize: 12, color: theme.hint }}>{sessionData?.scope_type === 'all' ? '全量盘点' : `分类：${sessionData?.category_name}`}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, height: 8, backgroundColor: theme.muted, borderRadius: 4, overflow: 'hidden' }}>
            <LinearGradient colors={allDone ? ['#36B37E', '#00875A'] : ['#2684FF', '#0052CC']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: '100%', width: `${progress * 100}%` }} />
          </View>
          <Text style={{ fontSize: 12, color: theme.sub, fontFamily: MONO }}>{Math.round(progress * 100)}%</Text>
        </View>
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <InventoryItemRow item={item} onUpdate={handleUpdate} />}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: allDone ? insets.bottom + 100 : insets.bottom + 175 }}
        ListEmptyComponent={
          <View style={{ paddingVertical: 64, alignItems: 'center' }}>
            <Text style={{ color: theme.hint, fontSize: 13 }}>暂无盘点商品</Text>
          </View>
        }
      />

      {/* 一键确认全部一致 */}
      {!allDone && (
        <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 130 }}>
          <PressableScale style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: theme.card, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: '#0052CC' }} onPress={handleConfirmAllMatch}>
            <Zap size={16} color="#0052CC" />
            <Text style={{ fontSize: 14, fontWeight: '700', color: '#0052CC' }}>全部与账面一致</Text>
          </PressableScale>
        </View>
      )}

      {/* 吸底统计 + 完成按钮 */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: theme.card, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 12, borderTopWidth: 0.5, borderTopColor: theme.divider }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <Text style={{ fontSize: 13, color: theme.sub }}>
            已核对 <Text style={{ fontWeight: '800', color: theme.text, fontFamily: MONO }}>{completedCount}/{items.length}</Text>
          </Text>
          <Text style={{ fontSize: 13, color: diffCount > 0 ? '#DE350B' : '#6B778C' }}>
            差异 <Text style={{ fontWeight: '800', color: diffCount > 0 ? '#DE350B' : '#172B4D', fontFamily: MONO }}>{diffCount}</Text> 项
          </Text>
        </View>
        <PressableScale
          disabled={!allDone}
          style={{ backgroundColor: allDone ? '#0052CC' : '#E4E7EC', paddingVertical: 15, borderRadius: 12, alignItems: 'center' }}
          onPress={() => setShowConfirm(true)}
        >
          <Text style={{ color: allDone ? '#fff' : '#97A0AF', fontWeight: '700', fontSize: 16 }}>
            {allDone ? '确认盘点完成' : `还有 ${items.length - completedCount} 件待核对`}
          </Text>
        </PressableScale>
      </View>

      {/* 结果汇总弹窗 */}
      <AlertDialog open={showConfirm} onOpenChange={setShowConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>盘点结果汇总</AlertDialogTitle>
            <AlertDialogDescription>
              共盘点 {items.length} 件商品{'\n'}
              已核对：{completedCount} 件{'\n'}
              {diffCount > 0 ? `存在差异：${diffCount} 件` : '无差异，全部一致'}{'\n\n'}
              确认后系统将自动调整差异商品的库存，并生成盘点日志，此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel><Text>取消</Text></AlertDialogCancel>
            <AlertDialogAction onPress={handleConfirm} disabled={confirming}>
              {confirming ? <ActivityIndicator size="small" color="#fff" /> : <Text>确认调整库存</Text>}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </View>
  );
}