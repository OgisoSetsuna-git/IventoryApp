import { useState, useCallback, useRef } from 'react';
import {
  View, Text, TextInput, Pressable, ScrollView, KeyboardAvoidingView,
  ActivityIndicator, Modal,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X, Search, ChevronRight, Package, Inbox, AlertTriangle, ScanLine } from 'lucide-react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useSession } from '@/ctx';
import { supabase } from '@/client/supabase';
import { getProducts, performOutbound, undoStockLog } from '@/lib/database';
import type { Product } from '@/types';
import StepperInput from '@/components/StepperInput';
import { PressableScale } from '@/components/ui/pressable-scale';
import { EmptyState } from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/toast';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/lib/use-theme';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const NOTE_TEMPLATES = ['领用', '调拨', '报损', '其他'];
const MONO = process.env.EXPO_OS === 'ios' ? 'Menlo' : 'monospace';

export default function OutboundScreen() {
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
  const [showLargeConfirm, setShowLargeConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [recent, setRecent] = useState<Product[]>([]);
  const [sort, setSort] = useState<'stock' | 'name'>('stock');
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const scannedRef = useRef(false);
  const insets = useSafeAreaInsets();

  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      const data = await getProducts({ searchQuery: search });
      if (!active) return;
      setProducts(data);
      if (params.productId && !selected) {
        const p = data.find((x) => x.id === params.productId);
        if (p && p.stock > 0) { setSelected(p); setQty(1); setStep(2); }
      }
    })();
    return () => { active = false; };
  }, [search, params.productId]));

  const sorted = [...products].sort((a, b) =>
    sort === 'stock' ? b.stock - a.stock : a.name.localeCompare(b.name, 'zh')
  );

  const handleSelect = (p: Product) => {
    setSelected(p);
    setQty(Math.min(1, p.stock));
    setNote('');
    setNoteType('');
    setError('');
    setRecent((prev) => [p, ...prev.filter((x) => x.id !== p.id)].slice(0, 6));
    setStep(2);
  };

  const maxQty = selected?.stock ?? 0;
  const overSell = qty > maxQty;
  const afterStock = Math.max(0, (selected?.stock ?? 0) - qty);
  const isLarge = maxQty > 0 && qty > maxQty * 0.5;

  const handleConfirm = async () => {
    if (!selected || !session?.user) return;
    if (qty > selected.stock) { setError('库存不足，无法出库'); setShowConfirm(false); setShowLargeConfirm(false); return; }
    setSubmitting(true);
    setError('');
    try {
      const { data: prof } = await supabase.from('profiles').select('username').eq('id', session.user.id).single();
      const name = prof?.username ?? session.user.email?.replace('@miaoda.com', '') ?? '操作员';
      const logId = await performOutbound(selected.id, qty, session.user.id, name, note || undefined, noteType || undefined);
      haptic('success');
      toast.showWithAction(`✓ 出库成功，库存 -${qty}`, 'success', {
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
      setError(e.message ?? '出库失败，请重试');
    } finally {
      setSubmitting(false);
      setShowConfirm(false);
      setShowLargeConfirm(false);
    }
  };

  const onPressConfirm = () => {
    if (overSell) return;
    if (isLarge) { setShowLargeConfirm(true); return; }
    setShowConfirm(true);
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
    if (found && found.stock > 0) handleSelect(found);
    else toast.show(found ? '该商品库存不足，无法出库' : `未找到编码 ${code} 对应的商品`, 'info');
    setTimeout(() => { scannedRef.current = false; }, 1500);
  };

  const handleContinue = () => {
    setSelected(null);
    setQty(1);
    setNote('');
    setNoteType('');
    setError('');
    setStep(1);
  };

  return (
    <KeyboardAvoidingView behavior={process.env.EXPO_OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={{ paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => (step === 2 ? (setStep(1), setSelected(null)) : router.back())}>
          <X size={18} color="#0052CC" />
        </PressableScale>
        <Text style={{ fontSize: 20, fontWeight: '700', fontFamily: 'Outfit_700Bold', color: theme.text, flex: 1 }}>出库操作</Text>
        {step === 2 && (
          <PressableScale style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: theme.muted }} onPress={() => { setStep(1); setSelected(null); }}>
            <Text style={{ fontSize: 13, color: theme.sub, fontWeight: '500' }}>重选商品</Text>
          </PressableScale>
        )}
      </View>

      {step === 1 ? (
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card, marginHorizontal: 16, marginTop: 12, borderRadius: 12, paddingHorizontal: 12, gap: 8 }}>
            <Search size={16} color={theme.hint} />
            <TextInput style={{ flex: 1, paddingVertical: 11, fontSize: 14, fontFamily: 'Outfit_400Regular', color: theme.text }} placeholder="搜索商品名称或编码..." placeholderTextColor={theme.hint} value={search} onChangeText={setSearch} autoFocus returnKeyType="search" />
            {search.length > 0 ? (
              <Pressable onPress={() => setSearch('')} hitSlop={8}><X size={16} color={theme.hint} /></Pressable>
            ) : (
              <PressableScale style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: '#FFEBE6', alignItems: 'center', justifyContent: 'center' }} onPress={openScanner}>
                <ScanLine size={16} color="#DE350B" />
              </PressableScale>
            )}
          </View>

          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 10 }}>
            {([['stock', '按库存'], ['name', '按名称']] as const).map(([k, label]) => (
              <PressableScale key={k} style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 10, backgroundColor: sort === k ? '#DEEBFF' : '#F0F2F5' }} onPress={() => setSort(k)}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: sort === k ? '#0052CC' : '#6B778C' }}>{label}</Text>
              </PressableScale>
            ))}
          </View>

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
            {sorted.map((p) => {
              const zero = p.stock <= 0;
              return (
                <PressableScale
                  key={p.id}
                  disabled={zero}
                  style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: theme.card, borderBottomWidth: 0.5, borderBottomColor: theme.divider, opacity: zero ? 0.4 : 1 }}
                  onPress={() => !zero && handleSelect(p)}
                >
                  <View style={{ width: 44, height: 44, borderRadius: 10, overflow: 'hidden', marginRight: 10, backgroundColor: theme.primaryBg, alignItems: 'center', justifyContent: 'center' }}>
                    {p.image_url ? <Image source={{ uri: p.image_url }} style={{ width: 44, height: 44 }} contentFit="cover" /> : <Package size={20} color="#93C5FD" />}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', fontFamily: 'Outfit_600SemiBold', color: theme.text }} numberOfLines={1}>{p.name}</Text>
                    <Text style={{ fontSize: 11, color: theme.hint, marginTop: 2 }} numberOfLines={1}>{p.code}{p.category_name ? ` · ${p.category_name}` : ''}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', marginRight: 8 }}>
                    {zero ? (
                      <View style={{ backgroundColor: '#FFEBE6', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
                        <Text style={{ fontSize: 10, fontWeight: '600', color: '#DE350B' }}>缺货</Text>
                      </View>
                    ) : (
                      <>
                        <Text style={{ fontSize: 14, fontWeight: '800', color: theme.text, fontFamily: 'Outfit_800ExtraBold', fontVariant: ['tabular-nums'] }}>{p.stock}</Text>
                        <Text style={{ fontSize: 10, color: theme.hint }}>{p.unit}</Text>
                      </>
                    )}
                  </View>
                  {!zero && <ChevronRight size={16} color={theme.hint} />}
                </PressableScale>
              );
            })}
            {sorted.length === 0 && (
              <EmptyState icon={Inbox} title="未找到商品" description="换个关键词试试，或先去新增商品" actionLabel="新增商品" onAction={() => router.push('/(app)/product-new' as any)} />
            )}
          </ScrollView>
        </View>
      ) : (
        <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 140 }}>
          {/* 选中商品 */}
          <View style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: theme.card, borderRadius: 16, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 48, height: 48, borderRadius: 10, overflow: 'hidden', backgroundColor: theme.primaryBg, alignItems: 'center', justifyContent: 'center' }}>
              {selected?.image_url ? <Image source={{ uri: selected.image_url }} style={{ width: 48, height: 48 }} contentFit="cover" /> : <Package size={22} color="#93C5FD" />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 12, color: theme.hint }}>选中商品</Text>
              <Text style={{ fontSize: 16, fontWeight: '700', fontFamily: 'Outfit_700Bold', color: theme.text, marginTop: 2 }} numberOfLines={1}>{selected?.name}</Text>
              <Text style={{ fontSize: 12, color: theme.sub, marginTop: 2 }}>可用库存 <Text style={{ fontWeight: '700', color: theme.text, fontFamily: MONO }}>{selected?.stock}</Text> {selected?.unit}</Text>
            </View>
          </View>

          {/* 数量步进器 + 快捷增量 + 超卖校验（v19 拇指热区） */}
          <View style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: theme.card, borderRadius: 16, padding: 20, alignItems: 'center' }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.hint, letterSpacing: 1, alignSelf: 'flex-start', marginBottom: 16 }}>出库数量</Text>
            <StepperInput value={qty} min={1} max={maxQty} onChange={setQty} onMaxReached={() => setError(`最多可出 ${maxQty} ${selected?.unit}`)} />
            {/* 快捷增量（不超库存上限） */}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
              {[1, 5, 10, 20].filter((n) => qty + n <= maxQty).map((n) => (
                <PressableScale key={n} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10, backgroundColor: '#FFEBE6' }} onPress={() => { haptic('light'); setQty(qty + n); }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#DE350B', fontFamily: MONO, fontVariant: ['tabular-nums'] }}>+{n}</Text>
                </PressableScale>
              ))}
              {maxQty > qty && (
                <PressableScale style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10, backgroundColor: '#F0F2F5' }} onPress={() => { haptic('light'); setQty(maxQty); }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: theme.sub }}>全部出库</Text>
                </PressableScale>
              )}
            </View>
            {overSell ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, backgroundColor: '#FFEBE6', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 }}>
                <AlertTriangle size={14} color="#DE350B" />
                <Text style={{ fontSize: 12, color: '#DE350B', fontWeight: '600' }}>最多可出 {maxQty} {selected?.unit}</Text>
              </View>
            ) : (
              <Text style={{ fontSize: 12, color: theme.sub, marginTop: 14 }}>出库后剩余 <Text style={{ fontWeight: '700', color: afterStock === 0 ? '#DE350B' : '#172B4D', fontFamily: MONO }}>{afterStock}</Text> {selected?.unit}</Text>
            )}
          </View>

          {/* 备注模板 */}
          <View style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: theme.card, borderRadius: 16, padding: 16 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.hint, letterSpacing: 1, marginBottom: 12 }}>备注模板</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              {NOTE_TEMPLATES.map((t) => {
                const active = noteType === t;
                return (
                  <PressableScale key={t} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, backgroundColor: active ? '#0052CC' : '#F0F2F5' }} onPress={() => { setNoteType(active ? '' : t); if (!active) setNote(t); }}>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: active ? '#fff' : '#6B778C' }}>{t}</Text>
                  </PressableScale>
                );
              })}
            </View>
            <TextInput style={{ backgroundColor: theme.bg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, fontFamily: 'Outfit_400Regular', color: theme.text }} placeholder="自定义备注（可选）" placeholderTextColor={theme.hint} value={note} onChangeText={setNote} multiline />
          </View>

          {!!error && (
            <View style={{ marginHorizontal: 16, marginTop: 12, backgroundColor: '#FFEBE6', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, borderLeftWidth: 3, borderLeftColor: '#DE350B' }}>
              <Text style={{ color: '#DE350B', fontSize: 13 }}>{error}</Text>
            </View>
          )}

          {/* 大额出库二次确认 */}
          <AlertDialog open={showLargeConfirm} onOpenChange={setShowLargeConfirm}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>大额出库确认</AlertDialogTitle>
                <AlertDialogDescription>
                  本次出库 {qty} {selected?.unit}，已超过可用库存的 50%。{'\n'}
                  出库后剩余：{afterStock} {selected?.unit}{'\n'}
                  请确认操作无误。
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel><Text>再想想</Text></AlertDialogCancel>
                <AlertDialogAction onPress={handleConfirm} disabled={submitting}>
                  {submitting ? <ActivityIndicator size="small" color="#fff" /> : <Text>确认出库</Text>}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </ScrollView>
      )}

      {/* 底部固定操作区（v19 拇指热区） */}
      {step === 2 && (
        <View style={{ backgroundColor: theme.card, borderTopWidth: 0.5, borderTopColor: theme.divider, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 16, shadowColor: theme.shadow, shadowOffset: { width: 0, height: -2 }, shadowOpacity: 0.06, shadowRadius: 8 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <PressableScale style={{ flex: 1, backgroundColor: theme.card, paddingVertical: 15, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#DE350B' }} onPress={handleContinue}>
              <Text style={{ color: '#DE350B', fontWeight: '700', fontFamily: 'Outfit_700Bold', fontSize: 14 }}>继续添加</Text>
            </PressableScale>
            <AlertDialog open={showConfirm} onOpenChange={setShowConfirm}>
              <PressableScale
                disabled={overSell || maxQty <= 0}
                style={{ flex: 1.6, backgroundColor: overSell || maxQty <= 0 ? '#C4C9D4' : '#DE350B', paddingVertical: 15, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}
                onPress={onPressConfirm}
              >
                <Text style={{ color: '#fff', fontWeight: '700', fontFamily: 'Outfit_700Bold', fontSize: 15 }}>确认出库 {qty} {selected?.unit}</Text>
              </PressableScale>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>确认出库</AlertDialogTitle>
                  <AlertDialogDescription>
                    商品：{selected?.name}{'\n'}
                    数量：-{qty} {selected?.unit}{'\n'}
                    出库后库存：{afterStock} {selected?.unit}
                    {note ? `\n备注：${note}` : ''}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel><Text>取消</Text></AlertDialogCancel>
                  <AlertDialogAction onPress={handleConfirm} disabled={submitting}>
                    {submitting ? <ActivityIndicator size="small" color="#fff" /> : <Text>确认出库</Text>}
                  </AlertDialogAction>
                </AlertDialogFooter>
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