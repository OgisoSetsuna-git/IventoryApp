import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { Camera, Check, ChevronRight, Search, Wand2, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView,Modal,Platform,Pressable, ScrollView, Text, TextInput, 
  View, 
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { createProduct, getCategories } from '@/lib/database';
import { haptic } from '@/lib/haptics';
import { pickProductImage, uploadProductImage } from '@/lib/imageUtils';
import { useKeyboardHeight } from '@/lib/use-keyboard';
import { useTheme } from '@/lib/use-theme';
import type { Category } from '@/types';

const CODE_RE = /^[A-Z0-9-]+$/;
const CAT_COLORS = ['#1677FF', '#7C3AED', '#059669', '#D97706', '#DC2626', '#0891B2'];

function genCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = 'SKU-';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export default function ProductNewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const theme = useTheme();
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({
    name: '', code: '', unit: '件', warning_threshold: '0', stock: '0', unit_price: '',
  });
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [selectedCat, setSelectedCat] = useState<Category | null>(null);
  const [showCatPicker, setShowCatPicker] = useState(false);
  const [catSearch, setCatSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [codeError, setCodeError] = useState('');
  const keyboardHeight = useKeyboardHeight();

  useFocusEffect(useCallback(() => {
    (async () => { setCategories(await getCategories()); })();
  }, []));

  const set = (key: keyof typeof form) => (val: string) => {
    setForm((f) => ({ ...f, [key]: val }));
    setError('');
    if (key === 'code') setCodeError('');
  };

  const handlePickImage = async () => {
    const picked = await pickProductImage();
    if (picked) {
      // 上传云端存储（公开 URL），换机/重装/升级后图片不丢失
      const res = await uploadProductImage(picked);
      setImageUri(res.url);
      if (!res.cloud) {
        toast.show('图片仅保存在本机，未上传云端（重装 App 后可能丢失）', 'info');
      }
    }
  };

  const validate = (): string => {
    if (!form.name.trim()) return '请填写商品名称';
    if (!form.code.trim()) return '请填写商品编码';
    if (!CODE_RE.test(form.code.trim())) return '编码格式不正确';
    if (Number(form.stock) < 0) return '初始库存不能为负数';
    if (Number(form.warning_threshold) < 0) return '预警阈值不能为负数';
    return '';
  };

  const handleSave = async () => {
    if (!form.code.trim()) { setCodeError('请填写商品编码'); }
    else if (!CODE_RE.test(form.code.trim())) { setCodeError('仅支持大写字母、数字和横线'); }
    const err = validate();
    if (err) { setError(err); return; }
    setSaving(true);
    try {
      await createProduct({
        name: form.name.trim(),
        code: form.code.trim(),
        category_id: selectedCat?.id ?? null,
        category_name: selectedCat?.name ?? null,
        stock: Number(form.stock),
        warning_threshold: Number(form.warning_threshold),
        unit: form.unit || '件',
        image_url: imageUri,
        unit_price: form.unit_price.trim() ? Number(form.unit_price) : null,
      });
      haptic('success');
      toast.show('商品创建成功', 'success');
      router.back();
    } catch (e: any) {
      setError(e.message ?? '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 顶部导航 */}
      <View style={{ paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color={theme.primary} />
        </PressableScale>
        <Text style={{ fontSize: 20, fontWeight: '700', fontFamily: 'Nunito_700Bold', color: theme.text, flex: 1 }}>新增商品</Text>
      </View>

      <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 120 + (Platform.OS === 'android' ? keyboardHeight : 0) }}>
        {/* 商品图片 */}
        <View style={{ marginHorizontal: 16, marginTop: 20 }}>
          <Text style={{ fontSize: 12, fontWeight: '700', fontFamily: 'Nunito_700Bold', color: theme.hint, letterSpacing: 1, marginBottom: 12 }}>商品图片</Text>
          <PressableScale
            onPress={handlePickImage}
            style={{ width: 100, height: 100, borderRadius: 16, overflow: 'hidden', borderWidth: 2, borderStyle: 'dashed', borderColor: theme.border, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}
          >
            {imageUri ? (
              <Image source={{ uri: imageUri }} style={{ width: 100, height: 100 }} contentFit="cover" />
            ) : (
              <View style={{ alignItems: 'center', gap: 6 }}>
                <Camera size={28} color={theme.hint} />
                <Text style={{ fontSize: 11, fontFamily: 'Nunito_400Regular', color: theme.hint }}>点击上传</Text>
              </View>
            )}
          </PressableScale>
          {imageUri ? (
            <Pressable onPress={() => setImageUri(null)} style={{ marginTop: 6 }}>
              <Text style={{ fontSize: 12, fontFamily: 'Nunito_400Regular', color: '#DE350B' }}>移除图片</Text>
            </Pressable>
          ) : (
            <Text style={{ fontSize: 11, fontFamily: 'Nunito_400Regular', color: theme.hint, marginTop: 6 }}>支持 JPG/PNG，建议正方形</Text>
          )}
        </View>

        {/* 基本信息 */}
        <View style={{ marginHorizontal: 16, marginTop: 20 }}>
          <Text style={{ fontSize: 12, fontWeight: '700', fontFamily: 'Nunito_700Bold', color: theme.hint, letterSpacing: 1, marginBottom: 12 }}>基本信息</Text>
          <View style={{ backgroundColor: theme.card, borderRadius: 16, overflow: 'hidden', shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 8 }}>
            {/* 商品名称 */}
            <View style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
              <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>
                商品名称 <Text style={{ color: '#DE350B' }}>*</Text>
              </Text>
              <TextInput style={{ fontSize: 16, fontFamily: 'Nunito_400Regular', color: theme.text }} placeholder="例：A4复印纸" placeholderTextColor={theme.faint} value={form.name} onChangeText={set('name')} />
            </View>
            {/* 商品编码 */}
            <View style={{ paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 0.5, borderTopColor: theme.divider }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint }}>
                  商品编码 <Text style={{ color: '#DE350B' }}>*</Text>
                </Text>
                <PressableScale style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: theme.primaryBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 }} onPress={() => set('code')(genCode())}>
                  <Wand2 size={12} color={theme.primary} />
                  <Text style={{ fontSize: 11, fontWeight: '600', fontFamily: 'Nunito_600SemiBold', color: theme.primary }}>自动生成</Text>
                </PressableScale>
              </View>
              <TextInput style={{ fontSize: 16, fontFamily: 'Nunito_400Regular', color: theme.text }} placeholder="例：SKU-AB123" placeholderTextColor={theme.faint} value={form.code} onChangeText={set('code')} autoCapitalize="characters" />
              {!!codeError && <Text style={{ fontSize: 12, fontFamily: 'Nunito_400Regular', color: '#DE350B', marginTop: 4 }}>{codeError}</Text>}
            </View>
            {/* 所属分类 */}
            <PressableScale style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 0.5, borderTopColor: theme.divider }} onPress={() => { setCatSearch(''); setShowCatPicker(true); }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>所属分类</Text>
                <Text style={{ fontSize: 16, fontFamily: 'Nunito_400Regular', color: selectedCat ? theme.text : theme.faint }}>{selectedCat?.name ?? '点击选择分类'}</Text>
              </View>
              <ChevronRight size={16} color={theme.hint} />
            </PressableScale>
          </View>
        </View>

        {/* 库存设置 */}
        <View style={{ marginHorizontal: 16, marginTop: 20 }}>
          <Text style={{ fontSize: 12, fontWeight: '700', fontFamily: 'Nunito_700Bold', color: theme.hint, letterSpacing: 1, marginBottom: 12 }}>库存设置</Text>
          <View style={{ backgroundColor: theme.card, borderRadius: 16, overflow: 'hidden', shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 8 }}>
            <View style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
              <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>初始库存</Text>
              <TextInput style={{ fontSize: 16, fontFamily: 'Nunito_800ExtraBold', color: theme.text }} placeholder="0" placeholderTextColor={theme.faint} value={form.stock} onChangeText={set('stock')} keyboardType="number-pad" />
              <Text style={{ fontSize: 11, fontFamily: 'Nunito_400Regular', color: theme.hint, marginTop: 4 }}>创建后可直接设定，后续调整需通过出入库</Text>
            </View>
            <View style={{ paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 0.5, borderTopColor: theme.divider }}>
              <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>预警阈值</Text>
              <TextInput style={{ fontSize: 16, fontFamily: 'Nunito_400Regular', color: theme.text }} placeholder="0（为 0 则不预警）" placeholderTextColor={theme.faint} value={form.warning_threshold} onChangeText={set('warning_threshold')} keyboardType="number-pad" />
              <Text style={{ fontSize: 11, fontFamily: 'Nunito_400Regular', color: theme.hint, marginTop: 4 }}>库存低于该值时触发预警</Text>
            </View>
            <View style={{ paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 0.5, borderTopColor: theme.divider }}>
              <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>商品价格（元）</Text>
              <TextInput style={{ fontSize: 16, fontFamily: 'Nunito_400Regular', color: theme.text }} placeholder="选填，例：9.90" placeholderTextColor={theme.faint} value={form.unit_price} onChangeText={set('unit_price')} keyboardType="decimal-pad" />
              <Text style={{ fontSize: 11, fontFamily: 'Nunito_400Regular', color: theme.hint, marginTop: 4 }}>仅用于展示，不参与库存计算</Text>
            </View>
          </View>
        </View>

        {/* 计量单位 */}
        <View style={{ marginHorizontal: 16, marginTop: 20 }}>
          <Text style={{ fontSize: 12, fontWeight: '700', fontFamily: 'Nunito_700Bold', color: theme.hint, letterSpacing: 1, marginBottom: 12 }}>计量单位</Text>
          <View style={{ backgroundColor: theme.card, borderRadius: 16, overflow: 'hidden', paddingHorizontal: 16, paddingVertical: 14, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 8 }}>
            <TextInput style={{ fontSize: 16, fontFamily: 'Nunito_400Regular', color: theme.text }} placeholder="例：件、个、箱、kg、m²..." placeholderTextColor={theme.faint} value={form.unit} onChangeText={set('unit')} autoCapitalize="none" />
          </View>
          <Text style={{ fontSize: 11, fontFamily: 'Nunito_400Regular', color: theme.hint, marginTop: 6, marginLeft: 4 }}>可输入任意单位</Text>
        </View>

        {!!error && (
          <View style={{ marginHorizontal: 16, marginTop: 12, backgroundColor: '#FFEBE6', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, borderLeftWidth: 3, borderLeftColor: '#DE350B' }}>
            <Text style={{ fontFamily: 'Nunito_400Regular', color: '#DE350B', fontSize: 13 }}>{error}</Text>
          </View>
        )}
      </ScrollView>

      {/* 吸底保存按钮（键盘弹出时上移让位） */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: theme.card, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 12 + keyboardHeight, borderTopWidth: 0.5, borderTopColor: theme.border }}>
        <PressableScale
          onPress={handleSave}
          disabled={saving}
          style={{ backgroundColor: theme.primary, borderRadius: 12, paddingVertical: 15, alignItems: 'center', opacity: saving ? 0.6 : 1 }}
        >
          {saving
            ? <ActivityIndicator size="small" color="#fff" />
            : <Text style={{ color: '#fff', fontWeight: '700', fontFamily: 'Nunito_700Bold', fontSize: 16 }}>保存商品</Text>}
        </PressableScale>
      </View>

      {/* ── 高级分类选择器（底部弹出） ── */}
      <Modal visible={showCatPicker} transparent animationType="slide" onRequestClose={() => setShowCatPicker(false)}>
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(9,30,66,0.5)', justifyContent: 'flex-end' }}
          onPress={() => setShowCatPicker(false)}
        >
          <Pressable onPress={(e) => e.stopPropagation()}>
            <View style={{ backgroundColor: theme.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingBottom: insets.bottom + 12, maxHeight: 480 }}>
              {/* Handle */}
              <View style={{ alignItems: 'center', paddingVertical: 14 }}>
                <View style={{ width: 40, height: 4, backgroundColor: theme.faint, borderRadius: 2 }} />
              </View>
              {/* Title */}
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 12 }}>
                <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', fontFamily: 'Nunito_700Bold', color: theme.text }}>选择分类</Text>
                <PressableScale style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => setShowCatPicker(false)}>
                  <X size={16} color={theme.hint} />
                </PressableScale>
              </View>
              {/* 分类搜索 */}
              <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, marginBottom: 8, backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 10, gap: 6 }}>
                <Search size={14} color={theme.hint} />
                <TextInput
                  style={{ flex: 1, paddingVertical: 8, fontSize: 13, color: theme.text }}
                  placeholder="搜索分类..."
                  placeholderTextColor={theme.hint}
                  value={catSearch}
                  onChangeText={setCatSearch}
                  returnKeyType="search"
                />
                {catSearch.length > 0 && (
                  <Pressable onPress={() => setCatSearch('')} hitSlop={8}><X size={14} color={theme.hint} /></Pressable>
                )}
              </View>
              {/* List */}
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 340 }} keyboardShouldPersistTaps="handled">
                <PressableScale
                  style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: theme.divider }}
                  onPress={() => { setSelectedCat(null); setShowCatPicker(false); }}
                >
                  <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                    <X size={16} color={theme.hint} />
                  </View>
                  <Text style={{ flex: 1, fontSize: 15, fontFamily: 'Nunito_400Regular', color: theme.hint }}>不设置分类</Text>
                  {!selectedCat && <Check size={18} color={theme.primary} strokeWidth={2.5} />}
                </PressableScale>
                {categories
                  .filter((c) => !catSearch.trim() || c.name.toLowerCase().includes(catSearch.trim().toLowerCase()))
                  .map((c, i) => {
                  const clr = CAT_COLORS[i % CAT_COLORS.length];
                  const isSel = selectedCat?.id === c.id;
                  return (
                    <PressableScale
                      key={c.id}
                      style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: theme.divider, backgroundColor: isSel ? theme.primaryBg : theme.card }}
                      onPress={() => { setSelectedCat(c); setShowCatPicker(false); }}
                    >
                      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: clr + '20', alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                        <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: clr }} />
                      </View>
                      <Text style={{ flex: 1, fontSize: 15, fontFamily: isSel ? 'Nunito_700Bold' : 'Nunito_600SemiBold', color: isSel ? theme.primary : theme.text }}>{c.name}</Text>
                      {isSel && <Check size={18} color={theme.primary} strokeWidth={2.5} />}
                    </PressableScale>
                  );
                })}
                {categories.length > 0 && catSearch.trim().length > 0 && categories.filter((c) => c.name.toLowerCase().includes(catSearch.trim().toLowerCase())).length === 0 && (
                  <Text style={{ textAlign: 'center', color: theme.hint, fontSize: 13, paddingVertical: 24 }}>未找到「{catSearch.trim()}」相关分类</Text>
                )}
                <View style={{ height: 8 }} />
              </ScrollView>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}
