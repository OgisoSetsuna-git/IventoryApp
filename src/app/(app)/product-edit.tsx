import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Camera, Check, ChevronRight, ChevronRight as GoIcon, Search, Trash2, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView,Modal,Platform,Pressable, ScrollView, Text, TextInput, 
  View, 
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/ctx';
import {
  getCategories, getProductById, softDeleteProduct,updateProduct, 
} from '@/lib/database';
import { haptic } from '@/lib/haptics';
import { pickProductImage, uploadProductImage } from '@/lib/imageUtils';
import { useKeyboardHeight } from '@/lib/use-keyboard';
import { useTheme } from '@/lib/use-theme';
import type { Category, Product } from '@/types';

const CODE_RE = /^[A-Z0-9-]+$/;
const CAT_COLORS = ['#1677FF', '#7C3AED', '#059669', '#D97706', '#DC2626', '#0891B2'];

export default function ProductEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { isAdmin } = useSession();
  const [product, setProduct] = useState<Product | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({ name: '', code: '', unit: '件', warning_threshold: '0', unit_price: '' });
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [selectedCat, setSelectedCat] = useState<Category | null>(null);
  const [showCatPicker, setShowCatPicker] = useState(false);
  const [catSearch, setCatSearch] = useState('');
  const [showDelete, setShowDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [codeError, setCodeError] = useState('');
  const [initial, setInitial] = useState({ name: '', code: '', unit: '', warning_threshold: '', unit_price: '', image: '' });
  const keyboardHeight = useKeyboardHeight();

  useFocusEffect(useCallback(() => {
    if (!id) return;
    (async () => {
      const [p, cats] = await Promise.all([getProductById(id), getCategories()]);
      if (!p) { router.back(); return; }
      setProduct(p);
      setCategories(cats);
      const f = { name: p.name, code: p.code, unit: p.unit, warning_threshold: String(p.warning_threshold), unit_price: p.unit_price != null ? String(p.unit_price) : '' };
      setForm(f);
      setImageUri(p.image_url ?? null);
      setInitial({ name: p.name, code: p.code, unit: p.unit, warning_threshold: String(p.warning_threshold), unit_price: p.unit_price != null ? String(p.unit_price) : '', image: p.image_url ?? '' });
      if (p.category_id) setSelectedCat(cats.find((c) => c.id === p.category_id) ?? null);
    })();
  }, [id]));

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

  const dirty =
    form.name !== initial.name ||
    form.code !== initial.code ||
    form.unit !== initial.unit ||
    form.warning_threshold !== initial.warning_threshold ||
    form.unit_price !== initial.unit_price ||
    (imageUri ?? '') !== initial.image;

  const handleSave = async () => {
    if (!id) return;
    if (!form.name.trim()) { setError('商品名称不能为空'); return; }
    if (!form.code.trim()) { setCodeError('请填写商品编码'); return; }
    if (!CODE_RE.test(form.code.trim())) { setCodeError('仅支持大写字母、数字和横线'); return; }
    setSaving(true);
    try {
      await updateProduct(id, {
        name: form.name.trim(),
        code: form.code.trim(),
        unit: form.unit || '件',
        warning_threshold: Number(form.warning_threshold),
        category_id: selectedCat?.id ?? null,
        category_name: selectedCat?.name ?? null,
        image_url: imageUri,
        unit_price: form.unit_price.trim() ? Number(form.unit_price) : null,
      });
      haptic('success');
      toast.show('保存成功', 'success');
      router.back();
    } catch (e: any) {
      setError(e.message ?? '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!id) return;
    setShowDelete(false);
    await softDeleteProduct(id);
    toast.show('商品已删除', 'success');
    router.back();
  };

  if (!product) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg }}>
        <ActivityIndicator color={theme.primary} size="large" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 顶部导航 */}
      <View style={{ paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color={theme.primary} />
        </PressableScale>
        <Text style={{ fontSize: 20, fontWeight: '700', fontFamily: 'Nunito_700Bold', color: theme.text, flex: 1 }}>编辑商品</Text>
        {isAdmin && (
          <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => setShowDelete(true)}>
            <Trash2 size={16} color="#DE350B" />
          </PressableScale>
        )}
      </View>

      <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 120 + (Platform.OS === 'android' ? keyboardHeight : 0) }}>
        {/* 商品图片 */}
        <View style={{ marginHorizontal: 16, marginTop: 16 }}>
          <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 8 }}>商品图片</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <PressableScale
              onPress={handlePickImage}
              style={{ width: 90, height: 90, borderRadius: 14, overflow: 'hidden', borderWidth: 2, borderStyle: 'dashed', borderColor: theme.border, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}
            >
              {imageUri ? (
                <Image source={{ uri: imageUri }} style={{ width: 90, height: 90 }} contentFit="cover" />
              ) : (
                <View style={{ alignItems: 'center', gap: 4 }}>
                  <Camera size={26} color={theme.hint} />
                  <Text style={{ fontSize: 10, fontFamily: 'Nunito_400Regular', color: theme.hint }}>点击上传</Text>
                </View>
              )}
            </PressableScale>
            {imageUri ? (
              <Pressable onPress={() => setImageUri(null)}>
                <Text style={{ fontSize: 12, fontFamily: 'Nunito_400Regular', color: '#DE350B' }}>移除图片</Text>
              </Pressable>
            ) : (
              <Text style={{ fontSize: 11, fontFamily: 'Nunito_400Regular', color: theme.hint }}>支持 JPG/PNG</Text>
            )}
          </View>
        </View>

        {/* 当前库存（只读）+ 去调整 */}
        <View style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: theme.muted, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 12, fontFamily: 'Nunito_400Regular', color: theme.hint }}>当前库存（只读，通过入/出库调整）</Text>
            <PressableScale style={{ flexDirection: 'row', alignItems: 'center', gap: 1 }} onPress={() => router.push(`/(app)/inbound?productId=${id}` as any)}>
              <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.primary }}>去调整</Text>
              <GoIcon size={14} color={theme.primary} />
            </PressableScale>
          </View>
          <Text style={{ fontSize: 26, fontWeight: '800', fontFamily: 'Nunito_800ExtraBold', color: theme.text, marginTop: 6 }}>
            {product.stock} <Text style={{ fontSize: 14, fontWeight: '400', fontFamily: 'Nunito_400Regular', color: theme.hint }}>{product.unit}</Text>
          </Text>
        </View>

        {/* 基本信息 */}
        <View style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: theme.card, borderRadius: 16, overflow: 'hidden' }}>
          {/* 商品名称 */}
          <View style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
            <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>商品名称</Text>
            <TextInput
              style={{ fontSize: 15, fontFamily: 'Nunito_400Regular', color: theme.text }}
              placeholder="商品名称"
              placeholderTextColor={theme.faint}
              value={form.name}
              onChangeText={set('name')}
            />
          </View>
          {/* 商品编码 */}
          <View style={{ paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 0.5, borderTopColor: theme.divider }}>
            <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>商品编码</Text>
            <TextInput
              style={{ fontSize: 15, fontFamily: 'Nunito_400Regular', color: theme.text }}
              placeholder="商品编码"
              placeholderTextColor={theme.faint}
              value={form.code}
              onChangeText={set('code')}
              autoCapitalize="characters"
            />
            {!!codeError && <Text style={{ fontSize: 12, fontFamily: 'Nunito_400Regular', color: '#DE350B', marginTop: 4 }}>{codeError}</Text>}
          </View>
          {/* 所属分类（打开 Modal） */}
          <PressableScale
            style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 0.5, borderTopColor: theme.divider }}
            onPress={() => { setCatSearch(''); setShowCatPicker(true); }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>所属分类</Text>
              <Text style={{ fontSize: 15, fontFamily: 'Nunito_400Regular', color: selectedCat ? theme.text : theme.faint }}>{selectedCat?.name ?? '未分类'}</Text>
            </View>
            <ChevronRight size={16} color={theme.hint} />
          </PressableScale>
          {/* 预警阈值 */}
          <View style={{ paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 0.5, borderTopColor: theme.divider }}>
            <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>预警阈值</Text>
            <TextInput
              style={{ fontSize: 15, fontFamily: 'Nunito_400Regular', color: theme.text }}
              placeholder="0（为 0 则不预警）"
              placeholderTextColor={theme.faint}
              value={form.warning_threshold}
              onChangeText={set('warning_threshold')}
              keyboardType="number-pad"
            />
            <Text style={{ fontSize: 11, fontFamily: 'Nunito_400Regular', color: theme.hint, marginTop: 4 }}>库存低于该值时触发预警</Text>
          </View>
          {/* 商品价格 */}
          <View style={{ paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 0.5, borderTopColor: theme.divider }}>
            <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>商品价格（元）</Text>
            <TextInput
              style={{ fontSize: 15, fontFamily: 'Nunito_400Regular', color: theme.text }}
              placeholder="选填，例：9.90"
              placeholderTextColor={theme.faint}
              value={form.unit_price}
              onChangeText={set('unit_price')}
              keyboardType="decimal-pad"
            />
            <Text style={{ fontSize: 11, fontFamily: 'Nunito_400Regular', color: theme.hint, marginTop: 4 }}>仅用于展示，不参与库存计算</Text>
          </View>
        </View>

        {/* 计量单位 */}
        <View style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: theme.card, borderRadius: 16, overflow: 'hidden' }}>
          <View style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
            <Text style={{ fontSize: 12, fontFamily: 'Nunito_600SemiBold', color: theme.hint, marginBottom: 6 }}>计量单位</Text>
            <TextInput
              style={{ fontSize: 15, fontFamily: 'Nunito_400Regular', color: theme.text }}
              placeholder="例：件、个、箱、kg、m²..."
              placeholderTextColor={theme.faint}
              value={form.unit}
              onChangeText={set('unit')}
              autoCapitalize="none"
            />
          </View>
        </View>

        {!!error && <Text style={{ fontFamily: 'Nunito_400Regular', color: '#DE350B', fontSize: 13, marginHorizontal: 16, marginTop: 8 }}>{error}</Text>}
      </ScrollView>

      {/* 吸底保存按钮（键盘弹出时上移让位） */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: theme.card, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 12 + keyboardHeight, borderTopWidth: 0.5, borderTopColor: theme.border }}>
        <PressableScale
          onPress={handleSave}
          disabled={saving || !dirty}
          style={{ backgroundColor: dirty ? theme.primary : theme.faint, borderRadius: 12, paddingVertical: 15, alignItems: 'center' }}
        >
          {saving
            ? <ActivityIndicator size="small" color="#fff" />
            : <Text style={{ color: '#fff', fontWeight: '700', fontFamily: 'Nunito_700Bold', fontSize: 16 }}>保存修改</Text>}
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
              {/* Title row */}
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
                {/* 不设置分类 */}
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
                {/* 分类列表（支持搜索过滤） */}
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

      {/* 删除确认 */}
      <AlertDialog open={showDelete} onOpenChange={setShowDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除商品</AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除「{product.name}」吗？{'\n'}商品将被软删除，30天内可在「已删除商品」中恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel><Text>取消</Text></AlertDialogCancel>
            <AlertDialogAction onPress={handleDelete}><Text>删除</Text></AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </KeyboardAvoidingView>
  );
}
