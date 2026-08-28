import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowDownCircle, ChevronRight, Inbox, Package, ScanLine, Search, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView,Modal,Platform,Pressable, ScrollView, Text, TextInput, 
  useWindowDimensions, View, 
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '@/client/supabase';
import StepperInput from '@/components/StepperInput';
import {
  AlertDialog, AlertDialogContent,
} from '@/components/ui/alert-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/ctx';
import { getProducts, performInbound, undoStockLog } from '@/lib/database';
import { haptic } from '@/lib/haptics';
import { onSyncComplete } from '@/lib/sync';
import { useKeyboardHeight } from '@/lib/use-keyboard';
import { useTheme } from '@/lib/use-theme';
import type { Product } from '@/types';

const NOTE_TEMPLATES = ['采购入库', '退货入库', '盘盈调整', '其他'];
const MONO = 'Nunito_700Bold';
/** 快捷增量（+/- 成对，误加可立即减回） */
const QUICK_STEPS = [5, 10, 20, 50, 100];

export default function InboundScreen() {
  const router = useRouter();
  const toast = useToast();
  const { session } = useSession();
  const theme = useTheme();
  const params = useLocalSearchParams<{ productId?: string }>();
  const [step, setStep] = useState<1 | 2>(1);
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [selected, setSelected] = useState<Product | null>(null);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [noteType, setNoteType] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [recent, setRecent] = useState<Product[]>([]);
  const [sort, setSort] = useState<'stock' | 'name'>('stock');
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const scannedRef = useRef(false);
  const insets = useSafeAreaInsets();
  const { width: winWidth } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  const scrollRef = useRef<ScrollView>(null);

  const loadProducts = useCallback(async (q: string) => {
    return getProducts({ searchQuery: q });
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      const data = await loadProducts(search);
      if (!active) return;
      setProducts(data);
      // deep link：从商品页"入库"入口直接进入表单
      if (params.productId && !selected) {
        const p = data.find((x) => x.id === params.productId);
        if (p) { setSelected(p); setQty(1); setStep(2); }
      }
    })();
    return () => { active = false; };
  }, [search, params.productId, selected, loadProducts]));

  // 云端同步完成后刷新选品列表（登录后首屏不再长时间空数据）
  useEffect(() => onSyncComplete(() => {
    void loadProducts(search).then(setProducts);
  }), [search, loadProducts]);

  const sorted = [...products].sort((a, b) =>
    sort === 'stock' ? b.stock - a.stock : a.name.localeCompare(b.name, 'zh')
  );

  const handleSelect = (p: Product) => {
    setSelected(p);
    setQty(1);
    setNote('');
    setNoteType('');
    setError('');
    setRecent((prev) => [p, ...prev.filter((x) => x.id !== p.id)].slice(0, 6));
    setStep(2);
  };

  const openScanner = async () => {
    if (process.env.EXPO_OS === 'web') {
      toast.show('扫码功能请在手机端使用', 'info');
      return;
    }
    if (permission?.granted) { setScanning(true); return; }
    const res = await requestPermission();
    if (res.granted) setScanning(true);
    else toast.show('需要相机权限才能扫码', 'info');
  };

  const handleScan = (data: { data: string }) => {
    const code = data?.data;
    if (!code || scannedRef.current) return;
    scannedRef.current = true;
    const found = products.find((p) => p.code === code);
    setScanning(false);
    if (found) handleSelect(found);
    else { toast.show(`未找到编码 ${code} 对应的商品`, 'info'); }
    setTimeout(() => { scannedRef.current = false; }, 1500);
  };

  const handleConfirm = async () => {
    if (!selected || !session?.user) return;
    setSubmitting(true);
    setError('');
    try {
      const { data: prof } = await supabase.from('profiles').select('username').eq('id', session.user.id).single();
      const name = prof?.username ?? session.user.email?.replace('@miaoda.com', '') ?? '操作员';
      const logId = await performInbound(selected.id, qty, session.user.id, name, note || undefined, noteType || undefined);
      haptic('success');
      toast.showWithAction(`✓ 入库成功，库存 +${qty}`, 'success', {
        label: '撤回',
        onPress: async () => {
          try {
            await undoStockLog(logId);
            haptic('success');
            toast.show('已撤回，库存已恢复', 'info');
          } catch {
            toast.show('撤回失败，请稍后重试', 'error');
          }
        },
      });
      router.back();
    } catch (e: any) {
      setError(e.message ?? '入库失败，请重试');
    } finally {
      setSubmitting(false);
      setShowConfirm(false);
    }
  };

  // 继续添加：重置表单回到选品页
  const handleContinue = () => {
    setSelected(null);
    setQty(1);
    setNote('');
    setNoteType('');
    setError('');
    setStep(1);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={{ paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => (step === 2 ? (setStep(1), setSelected(null)) : router.back())}>
          <X size={18} color="#0052CC" />
        </PressableScale>
        <Text style={{ fontSize: 20, fontWeight: '700', fontFamily: 'Nunito_700Bold', color: theme.text, flex: 1 }}>入库操作</Text>
        {step === 2 && (
          <PressableScale style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: theme.muted }} onPress={() => { setStep(1); setSelected(null); }}>
            <Text style={{ fontSize: 13, color: theme.sub, fontWeight: '500' }}>重选商品</Text>
          </PressableScale>
        )}
      </View>

      {step === 1 ? (
        <View style={{ flex: 1 }}>
          {/* 搜索框 + 扫码 + 清除按钮 */}
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card, marginHorizontal: 16, marginTop: 12, borderRadius: 12, paddingHorizontal: 12, gap: 8 }}>
            <Search size={16} color={theme.hint} />
            <TextInput style={{ flex: 1, paddingVertical: 11, fontSize: 14, fontFamily: 'Nunito_400Regular', color: theme.text }} placeholder="搜索商品名称或编码..." placeholderTextColor={theme.hint} value={search} onChangeText={setSearch} autoFocus returnKeyType="search" />
            {search.length > 0 ? (
              <Pressable onPress={() => setSearch('')} hitSlop={8}><X size={16} color={theme.hint} /></Pressable>
            ) : (
              <PressableScale style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: '#DEEBFF', alignItems: 'center', justifyContent: 'center' }} onPress={openScanner}>
                <ScanLine size={16} color="#0052CC" />
              </PressableScale>
            )}
          </View>

          {/* 排序 */}
          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 10 }}>
            {([['stock', '按库存'], ['name', '按名称']] as const).map(([k, label]) => (
              <PressableScale key={k} style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 10, backgroundColor: sort === k ? '#DEEBFF' : '#F0F2F5' }} onPress={() => setSort(k)}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: sort === k ? '#0052CC' : '#6B778C' }}>{label}</Text>
              </PressableScale>
            ))}
          </View>

          {/* 最近操作商品 */}
          {search.length === 0 && recent.length > 0 && (
            <View style={{ paddingHorizontal: 16, marginTop: 12 }}>
              <Text style={{ fontSize: 11, fontWeight: '600', color: theme.hint, marginBottom: 6 }}>最近操作</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {recent.map((p) => (
                  <PressableScale key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: theme.card, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: theme.border }} onPress={() => handleSelect(p)}>
                    <Text style={{ fontSize: 12, color: theme.text, fontWeight: '500' }} numberOfLines={1}>{p.name}</Text>
                  </PressableScale>
                ))}
              </ScrollView>
            </View>
          )}

          <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ marginTop: 8 }}>
            {sorted.map((p) => (
              <PressableScale key={p.id} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: theme.card, borderBottomWidth: 0.5, borderBottomColor: theme.divider }} onPress={() => handleSelect(p)}>
                <View style={{ width: 44, height: 44, borderRadius: 10, overflow: 'hidden', marginRight: 10, backgroundColor: theme.primaryBg, alignItems: 'center', justifyContent: 'center' }}>
                  {p.image_url ? <Image source={{ uri: p.image_url }} style={{ width: 44, height: 44 }} contentFit="cover" /> : <Package size={20} color="#93C5FD" />}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', fontFamily: 'Nunito_600SemiBold', color: theme.text }} numberOfLines={1}>{p.name}</Text>
                  <Text style={{ fontSize: 11, color: theme.hint, marginTop: 2 }} numberOfLines={1}>{p.code}{p.category_name ? ` · ${p.category_name}` : ''}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', marginRight: 8 }}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: theme.text, fontFamily: 'Nunito_800ExtraBold', fontVariant: ['tabular-nums'] }}>{p.stock}</Text>
                  <Text style={{ fontSize: 10, color: theme.hint }}>{p.unit}</Text>
                </View>
                <ChevronRight size={16} color={theme.hint} />
              </PressableScale>
            ))}
            {sorted.length === 0 && (
              <EmptyState icon={Inbox} title="未找到商品" description="换个关键词试试，或先去新增商品" actionLabel="新增商品" onAction={() => router.push('/(app)/product-new' as any)} />
            )}
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 140 }}
        >
          {/* 选中商品卡片（放大展示） */}
          <View style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: theme.card, borderRadius: 16, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 72, height: 72, borderRadius: 14, overflow: 'hidden', backgroundColor: theme.primaryBg, alignItems: 'center', justifyContent: 'center' }}>
              {selected?.image_url ? <Image source={{ uri: selected.image_url }} style={{ width: 72, height: 72 }} contentFit="cover" /> : <Package size={30} color="#93C5FD" />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 12, color: theme.hint }}>选中商品</Text>
              <Text style={{ fontSize: 18, fontWeight: '700', fontFamily: 'Nunito_700Bold', color: theme.text, marginTop: 2 }} numberOfLines={1}>{selected?.name}</Text>
              <Text style={{ fontSize: 13, color: theme.sub, marginTop: 3 }}>
                当前库存 <Text style={{ fontWeight: '800', color: theme.text, fontFamily: MONO, fontSize: 15 }}>{selected?.stock}</Text> {selected?.unit}
                {selected?.category_name ? ` · ${selected.category_name}` : ''}
              </Text>
            </View>
          </View>

          {/* 数量步进器 + 快捷增减（紧凑布局，+/- 成对可回退） */}
          <View style={{ marginHorizontal: 16, marginTop: 12, backgroundColor: theme.card, borderRadius: 14, padding: 14 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.hint, letterSpacing: 1, alignSelf: 'flex-start', marginBottom: 10 }}>入库数量</Text>
            <StepperInput compact value={qty} min={1} onChange={setQty} quickSteps={[]} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, justifyContent: 'center' }}>
              {QUICK_STEPS.map((n) => {
                const disabled = qty - n < 1;
                return (
                  <PressableScale key={-n} disabled={disabled} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: theme.muted, opacity: disabled ? 0.35 : 1 }} onPress={() => { haptic('light'); setQty(Math.max(1, qty - n)); }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: theme.sub, fontFamily: MONO, fontVariant: ['tabular-nums'] }}>-{n}</Text>
                  </PressableScale>
                );
              })}
              {QUICK_STEPS.map((n) => (
                <PressableScale key={n} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: theme.primaryBg }} onPress={() => { haptic('light'); setQty(qty + n); }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: theme.primary, fontFamily: MONO, fontVariant: ['tabular-nums'] }}>+{n}</Text>
                </PressableScale>
              ))}
            </View>
          </View>

          {/* 备注模板 */}
          <View style={{ marginHorizontal: 16, marginTop: 12, backgroundColor: theme.card, borderRadius: 14, padding: 14 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.hint, letterSpacing: 1, marginBottom: 10 }}>备注模板</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {NOTE_TEMPLATES.map((t) => {
                const active = noteType === t;
                return (
                  <PressableScale key={t} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, backgroundColor: active ? '#0052CC' : '#F0F2F5' }} onPress={() => { setNoteType(active ? '' : t); if (!active) setNote(t); }}>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: active ? '#fff' : '#6B778C' }}>{t}</Text>
                  </PressableScale>
                );
              })}
            </View>
            <TextInput
              style={{ backgroundColor: theme.bg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, fontFamily: 'Nunito_400Regular', color: theme.text }}
              placeholder="自定义备注（可选）"
              placeholderTextColor={theme.hint}
              value={note}
              onChangeText={setNote}
              multiline
              onFocus={() => scrollRef.current?.scrollToEnd({ animated: true })}
            />
          </View>

          {!!error && (
            <View style={{ marginHorizontal: 16, marginTop: 12, backgroundColor: '#FFEBE6', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, borderLeftWidth: 3, borderLeftColor: '#DE350B' }}>
              <Text style={{ color: '#DE350B', fontSize: 13 }}>{error}</Text>
            </View>
          )}
        </ScrollView>
      )}

      {/* 底部固定操作区：键盘弹出时自动上移让位 */}
      {step === 2 && (
        <View style={{ backgroundColor: theme.card, borderTopWidth: 0.5, borderTopColor: theme.divider, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 16 + keyboardHeight, shadowColor: theme.shadow, shadowOffset: { width: 0, height: -2 }, shadowOpacity: 0.06, shadowRadius: 8 }}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'stretch' }}>
            <PressableScale style={{ flex: 0.8, backgroundColor: theme.muted, paddingVertical: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }} onPress={handleContinue}>
              <Text style={{ color: theme.sub, fontWeight: '700', fontFamily: 'Nunito_700Bold', fontSize: 13 }} numberOfLines={1}>继续添加</Text>
            </PressableScale>
            <AlertDialog open={showConfirm} onOpenChange={setShowConfirm}>
              <PressableScale style={{ flex: 2, backgroundColor: '#0052CC', paddingVertical: 15, borderRadius: 12, alignItems: 'center', justifyContent: 'center', shadowColor: '#0052CC', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.35, shadowRadius: 8 }} onPress={() => setShowConfirm(true)}>
                <Text style={{ color: '#fff', fontWeight: '800', fontFamily: 'Nunito_800ExtraBold', fontSize: 13 }} numberOfLines={1}>确认入库 {qty} {selected?.unit}</Text>
              </PressableScale>

              {/* 确认入库对话框（像素宽度：百分比宽度会被动画容器吃掉，必须显式给宽） */}
              <AlertDialogContent className="gap-0 rounded-2xl p-0" style={{ width: Math.min(winWidth - 32, 430) }}>
                <View style={{ padding: 20, paddingBottom: 16 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                    <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: '#DEEBFF', alignItems: 'center', justifyContent: 'center' }}>
                      <ArrowDownCircle size={22} color="#0052CC" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 18, fontWeight: '800', fontFamily: 'Nunito_800ExtraBold', color: theme.text }}>确认入库</Text>
                      <Text style={{ fontSize: 12, color: theme.hint, marginTop: 1 }}>请核对以下信息后确认</Text>
                    </View>
                  </View>
                  <View style={{ backgroundColor: theme.muted, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 4 }}>
                    {[
                      { label: '商品', value: selected?.name ?? '' },
                      { label: '入库数量', value: `+${qty} ${selected?.unit ?? ''}`, strong: true, color: '#00875A' },
                      { label: '入库后库存', value: `${(selected?.stock ?? 0) + qty} ${selected?.unit ?? ''}`, strong: true },
                      ...(note ? [{ label: '备注', value: note }] : []),
                    ].map((row, i, arr) => (
                      <View key={row.label} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderBottomWidth: i < arr.length - 1 ? 0.5 : 0, borderBottomColor: theme.divider }}>
                        <Text style={{ width: 84, fontSize: 13, color: theme.hint }}>{row.label}</Text>
                        <Text
                          numberOfLines={2}
                          style={{
                            flex: 1, textAlign: 'right', fontSize: row.strong ? 16 : 13,
                            fontWeight: row.strong ? '800' : '400',
                            fontFamily: row.strong ? 'Nunito_800ExtraBold' : 'Nunito_400Regular',
                            color: row.color ?? theme.text,
                          }}
                        >
                          {row.value}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingBottom: 20 }}>
                  <PressableScale style={{ flex: 1, backgroundColor: theme.muted, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }} onPress={() => setShowConfirm(false)}>
                    <Text style={{ color: theme.sub, fontWeight: '700', fontFamily: 'Nunito_700Bold', fontSize: 15 }} numberOfLines={1}>取消</Text>
                  </PressableScale>
                  <PressableScale style={{ flex: 1.6, backgroundColor: '#0052CC', height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', shadowColor: '#0052CC', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.3, shadowRadius: 8 }} onPress={handleConfirm} disabled={submitting}>
                    {submitting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800', fontFamily: 'Nunito_800ExtraBold', fontSize: 15 }} numberOfLines={1}>确认入库</Text>}
                  </PressableScale>
                </View>
              </AlertDialogContent>
            </AlertDialog>
          </View>
        </View>
      )}

      {/* 扫码 Modal */}
      <Modal visible={scanning} animationType="slide" onRequestClose={() => setScanning(false)}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView style={{ flex: 1 }} barcodeScannerSettings={{ barcodeTypes: ['qr', 'code128', 'code39', 'ean13', 'ean8'] }} onBarcodeScanned={handleScan} />
          <View style={{ position: 'absolute', top: insets.top + 12, left: 16, right: 16, flexDirection: 'row', justifyContent: 'flex-end' }}>
            <PressableScale style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }} onPress={() => setScanning(false)}>
              <X size={20} color="#fff" />
            </PressableScale>
          </View>
          <View style={{ position: 'absolute', bottom: insets.bottom + 40, left: 0, right: 0, alignItems: 'center' }}>
            <View style={{ backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 20 }}>
              <Text style={{ color: '#fff', fontSize: 14 }}>将条码 / 二维码对准框内</Text>
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}
