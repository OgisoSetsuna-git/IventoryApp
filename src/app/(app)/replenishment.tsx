import { useFocusEffect, useRouter } from 'expo-router';
import { ClipboardList, Minus, Package, Plus, Share2, ShoppingCart, TrendingDown, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '@/components/ui/empty-state';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { addPurchaseItems, getProducts } from '@/lib/database';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/lib/use-theme';
import type { Product } from '@/types';

const MONO = 'Nunito_700Bold';
// 默认安全缓冲量 = 预警阈值 × 20%
const BUFFER_RATIO = 0.2;

interface SuggestRow {
  product: Product;
  suggest: number;
  buffer: number;
}

export default function ReplenishmentScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<SuggestRow[]>([]);
  const [bufferRatio, setBufferRatio] = useState(BUFFER_RATIO);
  const [exporting, setExporting] = useState(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const products = await getProducts();
      if (!active) return;
      setRows(products
        .filter((p) => p.warning_threshold > 0 && p.stock <= p.warning_threshold)
        .map((p) => {
          const buffer = Math.ceil(p.warning_threshold * bufferRatio);
          return { product: p, buffer, suggest: Math.max(1, p.warning_threshold - p.stock + buffer) };
        }));
      setLoading(false);
    })();
    return () => { active = false; };
  }, [bufferRatio]));

  const adjustQty = (id: string, delta: number) => {
    haptic('light');
    setRows((prev) => prev.map((r) =>
      r.product.id === id ? { ...r, suggest: Math.max(1, r.suggest + delta) } : r
    ));
  };

  const setQty = (id: string, text: string) => {
    const n = parseInt(text.replace(/[^0-9]/g, ''), 10);
    setRows((prev) => prev.map((r) =>
      r.product.id === id ? { ...r, suggest: isNaN(n) || n < 1 ? 1 : n } : r
    ));
  };

  const recalcWithBuffer = (ratio: number) => {
    haptic('light');
    setBufferRatio(ratio);
  };

  // 生成纯文本补货单并调起系统分享（Web 触发下载）
  const handleExport = async () => {
    if (!rows.length) return;
    setExporting(true);
    try {
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const lines: string[] = [
        '库存通 · 补货建议单',
        `生成日期：${dateStr}`,
        `共 ${rows.length} 项`,
        '──────────────────',
        ...rows.map((r, i) => {
          const p = r.product;
          return `${i + 1}. ${p.name}（${p.code}）\n   当前库存 ${p.stock}${p.unit} / 预警阈值 ${p.warning_threshold}\n   建议采购 ${r.suggest}${p.unit}（含安全缓冲 ${r.buffer}）`;
        }),
        '──────────────────',
        `建议采购数 =（预警阈值 - 当前库存）+ 安全缓冲量（预警阈值×${Math.round(bufferRatio * 100)}%）`,
      ];
      const content = lines.join('\n');

      if (process.env.EXPO_OS === 'web') {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `补货建议单_${dateStr}.txt`;
        a.click();
        URL.revokeObjectURL(url);
        toast.show('补货单已下载', 'success');
      } else {
        const { File, Paths } = await import('expo-file-system');
        const Sharing = await import('expo-sharing');
        const file = new File(Paths.cache, `replenishment_${Date.now()}.txt`);
        file.write(content);
        const canShare = typeof Sharing?.isAvailableAsync === 'function' && await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(file.uri, { mimeType: 'text/plain', dialogTitle: '分享补货建议单' });
        } else {
          toast.show('当前设备不支持分享，文件已写入缓存目录', 'info');
        }
      }
    } catch (e: unknown) {
      toast.show(e instanceof Error ? e.message : '导出失败，请重试', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleAddToList = async () => {
    if (!rows.length) return;
    try {
      const added = await addPurchaseItems(rows.map((r) => ({
        product_id: r.product.id,
        product_name: r.product.name,
        product_code: r.product.code,
        unit: r.product.unit,
        suggest_qty: r.suggest,
        stock: r.product.stock,
        warning_threshold: r.product.warning_threshold,
      })));
      haptic('success');
      toast.show(`✓ 已加入待采购清单${added ? `（新增 ${added} 项）` : '，已更新数量'}`, 'success');
    } catch (e: unknown) {
      toast.show(e instanceof Error ? e.message : '加入失败，请重试', 'error');
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 顶栏（适配刘海屏安全区） */}
      <View style={{ paddingHorizontal: 16, paddingTop: insets.top + 8, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color={theme.text} />
        </PressableScale>
        <Text style={{ fontSize: 18, fontWeight: '700', color: theme.text, flex: 1 }}>补货建议</Text>
        <PressableScale style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: theme.muted }} onPress={() => router.push('/(app)/purchase-list' as any)}>
          <ClipboardList size={14} color={theme.text} />
          <Text style={{ fontSize: 13, fontWeight: '600', color: theme.text }}>清单</Text>
        </PressableScale>
      </View>

      {/* 缓冲量设置 */}
      <View style={{ marginHorizontal: 16, marginBottom: 12, backgroundColor: theme.card, borderRadius: 12, padding: 12, gap: 8 }}>
        <Text style={{ fontSize: 12, color: theme.hint }}>安全缓冲量 = 预警阈值 ×</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[
            { label: '10%', ratio: 0.1 },
            { label: '20%', ratio: 0.2 },
            { label: '30%', ratio: 0.3 },
            { label: '50%', ratio: 0.5 },
          ].map((opt) => (
            <PressableScale
              key={opt.label}
              style={{ flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center', backgroundColor: bufferRatio === opt.ratio ? '#0052CC' : theme.muted }}
              onPress={() => recalcWithBuffer(opt.ratio)}
            >
              <Text style={{ fontSize: 13, fontWeight: '700', color: bufferRatio === opt.ratio ? '#fff' : theme.text }}>{opt.label}</Text>
            </PressableScale>
          ))}
        </View>
        <Text style={{ fontSize: 11, color: theme.faint }}>建议采购数 =（预警阈值 - 当前库存）+ 安全缓冲量</Text>
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color="#0052CC" />
        </View>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Package}
          title="库存状态良好"
          description="当前没有低于预警阈值的商品，无需补货"
        />
      ) : (
        <>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 100 }} showsVerticalScrollIndicator={false}>
            {rows.map(({ product: p, suggest, buffer }) => (
              <View key={p.id} style={{ backgroundColor: theme.card, borderRadius: 12, padding: 12, marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: p.stock <= 0 ? '#FFEBE6' : '#FFF0B3', alignItems: 'center', justifyContent: 'center' }}>
                    <TrendingDown size={18} color={p.stock <= 0 ? '#DE350B' : '#FF8B00'} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 15, fontWeight: '600', color: theme.text }} numberOfLines={1}>{p.name}</Text>
                    <Text style={{ fontSize: 12, color: theme.hint, marginTop: 2 }}>
                      库存 <Text style={{ color: p.stock <= 0 ? '#DE350B' : '#FF8B00', fontWeight: '700', fontFamily: MONO }}>{p.stock}</Text>
                      {'  '}阈值 <Text style={{ color: theme.text, fontWeight: '700', fontFamily: MONO }}>{p.warning_threshold}</Text>
                      {p.unit}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ fontSize: 11, color: theme.faint }}>缓冲 +{buffer}</Text>
                  </View>
                </View>

                {/* 建议采购数手动调整 */}
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 10 }}>
                  <Text style={{ fontSize: 12, color: theme.hint }}>建议采购</Text>
                  <PressableScale style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => adjustQty(p.id, -1)}>
                    <Minus size={14} color={theme.text} />
                  </PressableScale>
                  <TextInput
                    style={{ minWidth: 64, textAlign: 'center', fontSize: 16, fontWeight: '700', color: '#0052CC', fontFamily: MONO, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: theme.border }}
                    value={String(suggest)}
                    onChangeText={(t) => setQty(p.id, t)}
                    keyboardType="number-pad"
                    maxLength={6}
                  />
                  <PressableScale style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: '#DEEBFF', alignItems: 'center', justifyContent: 'center' }} onPress={() => adjustQty(p.id, 1)}>
                    <Plus size={14} color="#0052CC" />
                  </PressableScale>
                  <Text style={{ fontSize: 12, color: theme.hint }}>{p.unit}</Text>
                </View>
              </View>
            ))}
          </ScrollView>

          {/* 底部操作栏 */}
          <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: theme.card, borderTopWidth: 0.5, borderTopColor: theme.divider, paddingHorizontal: 16, paddingVertical: 12, paddingBottom: 20, flexDirection: 'row', gap: 10 }}>
            <PressableScale style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 13, borderRadius: 14, borderWidth: 1.5, borderColor: '#0052CC' }} onPress={handleExport} disabled={exporting}>
              {exporting ? <ActivityIndicator size="small" color="#0052CC" /> : <Share2 size={16} color="#0052CC" />}
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#0052CC' }}>导出分享</Text>
            </PressableScale>
            <PressableScale style={{ flex: 1.4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 13, borderRadius: 14, backgroundColor: '#0052CC' }} onPress={handleAddToList}>
              <ShoppingCart size={16} color="#fff" />
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>加入待采购清单</Text>
            </PressableScale>
          </View>
        </>
      )}
    </View>
  );
}
