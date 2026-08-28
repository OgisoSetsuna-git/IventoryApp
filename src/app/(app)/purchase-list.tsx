import { useFocusEffect, useRouter } from 'expo-router';
import { Minus, PackageCheck, Plus, Send, ShoppingCart, Trash2, Truck, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '@/components/ui/empty-state';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/ctx';
import type { PurchaseItem } from '@/lib/database';
import {
  deletePurchaseItem, getPurchaseList,
  markPurchaseOrdered, purchaseInbound, updatePurchaseQty,
} from '@/lib/database';
import { haptic } from '@/lib/haptics';
import { translateError } from '@/lib/errors';
import { useTheme } from '@/lib/use-theme';

const MONO = 'Nunito_700Bold';

type TabKey = 'all' | 'pending' | 'ordered';

export default function PurchaseListScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { session } = useSession();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [tab, setTab] = useState<TabKey>('all');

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
  const ordered = items.filter((i) => i.status === 'ordered');
  const tabs: { key: TabKey; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: pending.length + ordered.length },
    { key: 'pending', label: '待采购', count: pending.length },
    { key: 'ordered', label: '在途', count: ordered.length },
  ];
  const visible = tab === 'all' ? [...pending, ...ordered] : tab === 'pending' ? pending : ordered;

  const operatorId = session?.user?.id ?? '';
  const operatorName = session?.user?.email?.replace('@miaoda.com', '') ?? '操作员';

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

  /** 完成采购并入库 / 到货入库 */
  const handleInbound = async (it: PurchaseItem, note: string) => {
    haptic('medium');
    try {
      await purchaseInbound(it.id, operatorId, operatorName, note);
      setItems((prev) => prev.filter((x) => x.id !== it.id));
      toast.show(`已入库 ${it.suggest_qty}${it.unit ?? ''}「${it.product_name}」`, 'success');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : '入库失败', 'error');
    }
  };

  /** 仅标记已下单（待采购 → 在途）；失败回滚本地状态并提示具体原因 */
  const handleOrdered = async (it: PurchaseItem) => {
    haptic('light');
    setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, status: 'ordered' } : x)));
    try {
      await markPurchaseOrdered(it.id);
      toast.show(`「${it.product_name}」已标记下单，等待到货`, 'success');
    } catch (e) {
      // 回滚本地状态，避免界面与云端不一致
      setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, status: 'pending' } : x)));
      toast.show(translateError(e instanceof Error ? e.message : '标记失败'), 'error');
    }
  };

  const renderQtyEditor = (it: PurchaseItem) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <PressableScale style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => adjustQty(it.id, -1)}>
        <Minus size={15} color={theme.text} />
      </PressableScale>
      <TextInput
        style={{ minWidth: 58, textAlign: 'center', fontSize: 17, fontWeight: '800', color: theme.text, fontFamily: MONO, paddingVertical: 4, borderBottomWidth: 1.5, borderBottomColor: theme.border }}
        value={String(it.suggest_qty)}
        onChangeText={(t) => setQty(it.id, t)}
        keyboardType="number-pad"
        maxLength={6}
      />
      <PressableScale style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: it.status === 'ordered' ? '#FFF3D6' : '#DEEBFF', alignItems: 'center', justifyContent: 'center' }} onPress={() => adjustQty(it.id, 1)}>
        <Plus size={15} color={it.status === 'ordered' ? '#B25E09' : '#0052CC'} />
      </PressableScale>
    </View>
  );

  const renderCard = (it: PurchaseItem) => {
    const isOrdered = it.status === 'ordered';
    return (
      <View key={it.id} style={{ backgroundColor: theme.card, borderRadius: 14, padding: 14, marginBottom: 10 }}>
        {/* 商品行：状态点 + 名称 + 数量编辑 */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: isOrdered ? '#FF8B00' : '#DE350B' }} />
          <Text style={{ flex: 1, fontSize: 15, fontWeight: '700', color: theme.text }} numberOfLines={1}>{it.product_name}</Text>
          {renderQtyEditor(it)}
        </View>

        {/* 信息行 */}
        <Text style={{ fontSize: 12, color: theme.hint, marginTop: 8 }}>
          {isOrdered
            ? '状态：在途'
            : `当前库存：${it.stock}${it.unit ?? ''} · 触发阈值：${it.warning_threshold}`}
        </Text>

        {/* 操作按钮行 */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }}>
          {isOrdered ? (
            <PressableScale
              style={{ flex: 1, backgroundColor: '#00875A', paddingVertical: 11, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              onPress={() => handleInbound(it, '[采购] 到货入库')}
            >
              <Truck size={15} color="#fff" />
              <Text style={{ color: '#fff', fontWeight: '800', fontFamily: 'Nunito_800ExtraBold', fontSize: 14 }}>到货入库</Text>
            </PressableScale>
          ) : (
            <>
              <PressableScale
                style={{ flex: 1.4, backgroundColor: '#0052CC', paddingVertical: 11, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                onPress={() => handleInbound(it, '[采购] 完成入库')}
              >
                <PackageCheck size={15} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '800', fontFamily: 'Nunito_800ExtraBold', fontSize: 14 }} numberOfLines={1}>完成采购并入库</Text>
              </PressableScale>
              <PressableScale
                style={{ flex: 1, backgroundColor: theme.card, paddingVertical: 11, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: theme.border }}
                onPress={() => handleOrdered(it)}
              >
                <Send size={14} color={theme.sub} />
                <Text style={{ color: theme.sub, fontWeight: '700', fontFamily: 'Nunito_700Bold', fontSize: 13 }} numberOfLines={1}>仅标记已下单</Text>
              </PressableScale>
            </>
          )}
          <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: '#FFEBE6', alignItems: 'center', justifyContent: 'center' }} onPress={() => handleDelete(it.id)}>
            <Trash2 size={14} color="#DE350B" />
          </PressableScale>
        </View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 顶栏（适配刘海屏安全区） */}
      <View style={{ paddingHorizontal: 16, paddingTop: insets.top + 8, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color={theme.text} />
        </PressableScale>
        <Text style={{ fontSize: 18, fontWeight: '700', color: theme.text, flex: 1 }}>待处理采购清单</Text>
      </View>

      {/* 状态筛选 Tabs */}
      {!loading && items.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 10 }}>
          {tabs.map((t) => {
            const active = tab === t.key;
            return (
              <PressableScale
                key={t.key}
                style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, backgroundColor: active ? '#0052CC' : theme.muted }}
                onPress={() => { haptic('light'); setTab(t.key); }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: active ? '#fff' : theme.sub }}>
                  {t.label}({t.count})
                </Text>
              </PressableScale>
            );
          })}
        </View>
      )}

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color="#0052CC" />
        </View>
      ) : pending.length + ordered.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title="暂无待采购商品"
          description="去补货建议页生成补货单，一键加入待采购清单"
          actionLabel="生成补货建议"
          onAction={() => router.replace('/(app)/replenishment' as any)}
        />
      ) : visible.length === 0 ? (
        <EmptyState icon={ShoppingCart} title="当前分类暂无商品" description="切换上方筛选查看其它状态" />
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
          {visible.map((it) => renderCard(it))}
        </ScrollView>
      )}
    </View>
  );
}
