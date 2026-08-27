import { useFocusEffect, useRouter } from 'expo-router';
import { Check, Minus, Plus, ShoppingCart, Trash2, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import type { PurchaseItem } from '@/lib/database';
import {
  clearDonePurchases, deletePurchaseItem,
  getPurchaseList, markPurchaseDone, updatePurchaseQty,
} from '@/lib/database';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/lib/use-theme';

const MONO = 'Nunito_700Bold';

function formatTime(s: string): string {
  const d = new Date(s.replace(' ', 'T'));
  if (isNaN(d.getTime())) return s;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function PurchaseListScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [items, setItems] = useState<PurchaseItem[]>([]);

  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const data = await getPurchaseList();
      if (!active) return;
      setItems(data);
      setLoading(false);
    })();
    return () => { active = false; };
  }, []));

  const pending = items.filter((i) => i.status === 'pending');
  const done = items.filter((i) => i.status === 'done');

  const adjustQty = (id: string, delta: number) => {
    haptic('light');
    setItems((prev) => prev.map((it) =>
      it.id === id ? { ...it, suggest_qty: Math.max(1, it.suggest_qty + delta) } : it
    ));
  };

  const setQty = async (id: string, text: string) => {
    const n = parseInt(text.replace(/[^0-9]/g, ''), 10);
    const val = isNaN(n) || n < 1 ? 1 : n;
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, suggest_qty: val } : it)));
    try {
      await updatePurchaseQty(id, val);
    } catch {
      toast.show('保存数量失败', 'error');
    }
  };

  const handleDelete = (id: string) => {
    haptic('light');
    setItems((prev) => prev.filter((it) => it.id !== id));
    deletePurchaseItem(id).catch(() => toast.show('删除失败', 'error'));
  };

  const handleDone = (id: string) => {
    haptic('success');
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, status: 'done' } : it)));
    markPurchaseDone(id).catch(() => toast.show('标记失败', 'error'));
  };

  const handleClearDone = () => {
    if (!done.length) return;
    setShowClearConfirm(true);
  };

  const renderRow = (it: PurchaseItem, isDone: boolean) => (
    <View key={it.id} style={{ backgroundColor: theme.card, borderRadius: 12, padding: 12, marginBottom: 10, opacity: isDone ? 0.62 : 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: isDone ? '#E3FCEF' : '#DEEBFF', alignItems: 'center', justifyContent: 'center' }}>
          {isDone ? <Check size={18} color="#00875A" /> : <ShoppingCart size={18} color="#0052CC" />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: theme.text }} numberOfLines={1}>
            {it.product_name}
            {isDone ? <Text style={{ fontSize: 11, color: '#00875A', fontWeight: '600' }}>  已采购</Text> : null}
          </Text>
          <Text style={{ fontSize: 12, color: theme.hint, marginTop: 2 }} numberOfLines={1}>
            {it.product_code ?? ''} · 当前库存 {it.stock}{it.unit ?? ''}
          </Text>
        </View>
        <Text style={{ fontSize: 11, color: theme.faint }}>{formatTime(it.created_at)}</Text>
      </View>

      {!isDone && (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 10 }}>
          <Text style={{ fontSize: 12, color: theme.hint }}>待采购</Text>
          <PressableScale style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => adjustQty(it.id, -1)}>
            <Minus size={13} color={theme.text} />
          </PressableScale>
          <TextInput
            style={{ minWidth: 56, textAlign: 'center', fontSize: 15, fontWeight: '700', color: '#0052CC', fontFamily: MONO, paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: theme.border }}
            value={String(it.suggest_qty)}
            onChangeText={(t) => setQty(it.id, t)}
            keyboardType="number-pad"
            maxLength={6}
          />
          <PressableScale style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: '#DEEBFF', alignItems: 'center', justifyContent: 'center' }} onPress={() => adjustQty(it.id, 1)}>
            <Plus size={13} color="#0052CC" />
          </PressableScale>
          <View style={{ flex: 1 }} />
          <PressableScale style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: '#E3FCEF', flexDirection: 'row', alignItems: 'center', gap: 4 }} onPress={() => handleDone(it.id)}>
            <Check size={13} color="#00875A" />
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#00875A' }}>完成</Text>
          </PressableScale>
          <PressableScale style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: '#FFEBE6', alignItems: 'center', justifyContent: 'center' }} onPress={() => handleDelete(it.id)}>
            <Trash2 size={13} color="#DE350B" />
          </PressableScale>
        </View>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 顶栏（适配刘海屏安全区） */}
      <View style={{ paddingHorizontal: 16, paddingTop: insets.top + 8, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color={theme.text} />
        </PressableScale>
        <Text style={{ fontSize: 18, fontWeight: '700', color: theme.text, flex: 1 }}>待采购清单</Text>
        {done.length > 0 && (
          <PressableScale style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: theme.muted }} onPress={handleClearDone}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.hint }}>清空已完成</Text>
          </PressableScale>
        )}
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color="#0052CC" />
        </View>
      ) : items.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title="暂无待采购商品"
          description="去补货建议页生成补货单，一键加入待采购清单"
          actionLabel="生成补货建议"
          onAction={() => router.replace('/(app)/replenishment' as any)}
        />
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
          {pending.length > 0 && (
            <Text style={{ fontSize: 13, fontWeight: '700', color: theme.text, marginBottom: 8, marginTop: 4 }}>待采购 · {pending.length} 项</Text>
          )}
          {pending.map((it) => renderRow(it, false))}
          {done.length > 0 && (
            <Text style={{ fontSize: 13, fontWeight: '700', color: theme.hint, marginBottom: 8, marginTop: 12 }}>已完成 · {done.length} 项</Text>
          )}
          {done.map((it) => renderRow(it, true))}
        </ScrollView>
      )}

      {/* 清空已完成确认对话框（替代 Alert，Web 兼容） */}
      <AlertDialog open={showClearConfirm} onOpenChange={setShowClearConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>清空已完成</AlertDialogTitle>
            <AlertDialogDescription>
              确定删除 {done.length} 条已完成采购记录？删除后不可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel><Text>取消</Text></AlertDialogCancel>
            <AlertDialogAction
              onPress={() => {
                haptic('medium');
                setItems((prev) => prev.filter((it) => it.status !== 'done'));
                clearDonePurchases().catch(() => toast.show('清空失败', 'error'));
              }}
            >
              <Text>清空</Text>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </View>
  );
}
