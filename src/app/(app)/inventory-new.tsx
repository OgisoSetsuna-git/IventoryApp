import { useState, useCallback } from 'react';
import {
  View, Text, Pressable, ScrollView, ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { X, ClipboardList, AlertTriangle, Layers, Tag, Check } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSession } from '@/ctx';
import { supabase } from '@/client/supabase';
import {
  getCategories, getProducts, getActiveInventorySession, createInventorySession,
} from '@/lib/database';
import type { Category } from '@/types';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useTheme } from '@/lib/use-theme';

export default function InventoryNewScreen() {
  const router = useRouter();
  const { session } = useSession();
  const theme = useTheme();
  const [scope, setScope] = useState<'all' | 'category'>('all');
  const [categories, setCategories] = useState<Category[]>([]);
  const [catCounts, setCatCounts] = useState<Record<string, number>>({});
  const [totalCount, setTotalCount] = useState(0);
  const [selectedCats, setSelectedCats] = useState<string[]>([]);
  const [hasActiveSession, setHasActiveSession] = useState(false);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);

  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const [cats, products, activeSess] = await Promise.all([getCategories(), getProducts(), getActiveInventorySession()]);
      if (!active) return;
      setCategories(cats);
      setTotalCount(products.length);
      const counts: Record<string, number> = {};
      for (const p of products) {
        const key = p.category_id ?? '__none__';
        counts[key] = (counts[key] ?? 0) + 1;
      }
      setCatCounts(counts);
      if (activeSess) { setHasActiveSession(true); setExistingId(activeSess.id); }
      else { setHasActiveSession(false); setExistingId(null); }
      setLoading(false);
    })();
    return () => { active = false; };
  }, []));

  const toggleCat = (id: string) => {
    setSelectedCats((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedCount = selectedCats.reduce((sum, id) => sum + (catCounts[id] ?? 0), 0);

  const handleCreate = async () => {
    if (!session?.user) return;
    if (scope === 'category' && selectedCats.length === 0) return;
    setCreating(true);
    try {
      const { data: prof } = await supabase.from('profiles').select('username').eq('id', session.user.id).single();
      const name = prof?.username ?? session.user.email?.replace('@miaoda.com', '') ?? '操作员';
      const id = await createInventorySession({
        scope_type: scope,
        category_id: scope === 'category' ? selectedCats[0] : null,
        category_name: scope === 'category' ? categories.find((c) => c.id === selectedCats[0])?.name ?? null : null,
        created_by: session.user.id,
        created_by_name: name,
      });
      router.replace(`/(app)/inventory-check?id=${id}` as any);
    } catch (e: any) {
      // ignore
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg }}>
        <ActivityIndicator color={theme.primary} size="large" />
        <Text style={{ color: theme.hint, fontSize: 13, marginTop: 12 }}>正在检查盘点状态…</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={{ paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color={theme.primary} />
        </PressableScale>
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, flex: 1 }}>发起盘点</Text>
      </View>

      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }}>
        {hasActiveSession ? (
          <View style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: 'rgba(255,139,0,0.12)', borderRadius: 16, padding: 16, borderLeftWidth: 3, borderLeftColor: '#FF8B00' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={18} color="#FF8B00" />
              <Text style={{ fontSize: 15, fontWeight: '700', color: '#FF8B00' }}>当前有进行中的盘点</Text>
            </View>
            <Text style={{ fontSize: 13, color: theme.sub, marginTop: 8, lineHeight: 20 }}>请先完成或取消当前盘点，再发起新盘点。</Text>
            <PressableScale style={{ marginTop: 14, backgroundColor: '#FF8B00', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, alignSelf: 'flex-start' }} onPress={() => router.replace(`/(app)/inventory-check?id=${existingId}` as any)}>
              <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>继续盘点</Text>
            </PressableScale>
          </View>
        ) : (
          <>
            {/* 范围选择 */}
            <View style={{ marginHorizontal: 16, marginTop: 20 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.hint, letterSpacing: 1, marginBottom: 12 }}>选择盘点范围</Text>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                {([
                  { val: 'all' as const, label: '全仓盘点', desc: `共 ${totalCount} 件待核对`, icon: Layers, color: theme.primary, light: theme.primaryBg },
                  { val: 'category' as const, label: '按分类盘点', desc: selectedCats.length > 0 ? `已选 ${selectedCats.length} 类 / ${selectedCount} 件` : '选择指定分类', icon: Tag, color: '#6554C0', light: theme.muted },
                ] as const).map(({ val, label, desc, icon: Icon, color, light }) => {
                  const active = scope === val;
                  return (
                    <PressableScale
                      key={val}
                      style={{ flex: 1, borderRadius: 16, padding: 16, alignItems: 'center', gap: 8, backgroundColor: active ? theme.primary : theme.card, borderWidth: active ? 0 : 1, borderColor: theme.border }}
                      onPress={() => setScope(val)}
                    >
                      <View style={{ width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? 'rgba(255,255,255,0.2)' : light }}>
                        <Icon size={22} color={active ? '#fff' : color} />
                      </View>
                      <Text style={{ fontSize: 14, fontWeight: '700', marginTop: 2, color: active ? '#fff' : theme.text }}>{label}</Text>
                      <Text style={{ fontSize: 11, textAlign: 'center', lineHeight: 16, color: active ? '#B3D4FF' : theme.hint }}>{desc}</Text>
                    </PressableScale>
                  );
                })}
              </View>
            </View>

            {/* 分类多选 */}
            {scope === 'category' && (
              <View style={{ marginHorizontal: 16, marginTop: 20 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: theme.hint, letterSpacing: 1, marginBottom: 12 }}>选择分类（可多选）</Text>
                {categories.length === 0 ? (
                  <View style={{ backgroundColor: theme.card, borderRadius: 16, padding: 24, alignItems: 'center', gap: 8 }}>
                    <Tag size={24} color={theme.faint} />
                    <Text style={{ color: theme.hint, fontSize: 13 }}>暂无分类，请先前往商品管理创建分类</Text>
                  </View>
                ) : (
                  <View style={{ backgroundColor: theme.card, borderRadius: 16, overflow: 'hidden' }}>
                    {categories.map((c, idx) => {
                      const active = selectedCats.includes(c.id);
                      return (
                        <PressableScale
                          key={c.id}
                          style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: idx > 0 ? 0.5 : 0, borderTopColor: theme.divider }}
                          onPress={() => toggleCat(c.id)}
                        >
                          <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: active ? theme.primary : theme.faint, backgroundColor: active ? theme.primary : 'transparent', alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
                            {active && <Check size={14} color="#fff" />}
                          </View>
                          <Text style={{ flex: 1, fontSize: 14, fontWeight: '500', color: active ? theme.primary : theme.text }}>{c.name}</Text>
                          <Text style={{ fontSize: 12, color: theme.hint, fontFamily: process.env.EXPO_OS === 'ios' ? 'Menlo' : 'monospace' }}>{catCounts[c.id] ?? 0} 件</Text>
                        </PressableScale>
                      );
                    })}
                  </View>
                )}
              </View>
            )}

            {/* 提示条（warning 色） */}
            <View style={{ marginHorizontal: 16, marginTop: 20, backgroundColor: 'rgba(255,139,0,0.1)', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderLeftWidth: 3, borderLeftColor: '#FF8B00' }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,139,0,0.2)', alignItems: 'center', justifyContent: 'center' }}>
                <ClipboardList size={14} color="#FF8B00" />
              </View>
              <Text style={{ fontSize: 12, color: theme.sub, flex: 1, lineHeight: 20 }}>
                盘点期间将锁定入库和出库操作，盘点完成后自动解锁。建议在业务空闲时进行盘点。
              </Text>
            </View>

            {/* 开始按钮 */}
            <View style={{ marginHorizontal: 16, marginTop: 24 }}>
              {scope === 'category' && selectedCats.length === 0 ? (
                <View style={{ paddingVertical: 16, borderRadius: 14, alignItems: 'center', backgroundColor: theme.muted }}>
                  <Text style={{ color: theme.hint, fontWeight: '700', fontSize: 15 }}>请先选择分类</Text>
                </View>
              ) : (
                <PressableScale style={{ borderRadius: 14, overflow: 'hidden' }} onPress={handleCreate} disabled={creating}>
                  <LinearGradient colors={['#2684FF', '#0052CC', '#0747A6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ paddingVertical: 16, alignItems: 'center' }}>
                    {creating ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16, letterSpacing: 1 }}>开始盘点</Text>}
                  </LinearGradient>
                </PressableScale>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}