import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowDownCircle, ArrowUpCircle, Grid2x2, List, Package, Pencil, Plus, ShoppingCart, Trash2, Upload, X } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {Animated, FlatList, Pressable, RefreshControl, ScrollView,Text, TextInput, 
  View, 
} from 'react-native';
import { EmptyState } from '@/components/ui/empty-state';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/ctx';
import { getCategories, getProducts, softDeleteProduct } from '@/lib/database';
import { haptic } from '@/lib/haptics';
import { onSyncComplete, useSyncCompleted, useSyncStatus } from '@/lib/sync';
import { useTheme } from '@/lib/use-theme';
import type { Category, Product } from '@/types';
import { getStockStatus } from '@/types';

const STATUS_LABELS = [
  { key: 'all', label: '全部' },
  { key: 'normal', label: '正常' },
  { key: 'warning', label: '预警' },
  { key: 'zero', label: '缺货' },
] as const;

type StatusKey = (typeof STATUS_LABELS)[number]['key'];

const STATUS_COLOR: Record<string, string> = { normal: '#00875A', warning: '#FF8B00', zero: '#DE350B' };
const STATUS_BG: Record<string, string> = { normal: '#E3FCEF', warning: '#FFF0B3', zero: '#FFEBE6' };
const STATUS_LABEL_MAP: Record<string, string> = { normal: '正常', warning: '预警', zero: '缺货' };

function ProductRow({
  item,
  onPress,
  onLongPress,
  compact,
}: {
  item: Product;
  onPress: () => void;
  onLongPress: () => void;
  compact?: boolean;
}) {
  const theme = useTheme();
  const status = getStockStatus(item);
  const isZero = status === 'zero';
  const isWarning = status === 'warning';
  // 库存数字颜色：预警红 / 预警橙 / 正常
  const stockColor = isZero ? '#DE350B' : isWarning ? '#FF8B00' : theme.text;

  // 紧凑模式：隐藏图片与状态标签，仅保留编码/名称/库存，单屏 15+ 条
  if (compact) {
    return (
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 14,
          paddingVertical: 9,
          minHeight: 46,
          backgroundColor: theme.card,
          borderLeftWidth: isZero ? 3 : 0,
          borderLeftColor: '#DE350B',
          borderBottomWidth: 0.5,
          borderBottomColor: theme.divider,
        }}
      >
        <Text style={{ fontSize: 12, color: theme.hint, fontFamily: 'Nunito_500Medium', width: 96 }} numberOfLines={1}>{item.code}</Text>
        <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: theme.text, marginHorizontal: 8 }} numberOfLines={1}>{item.name}</Text>
        <View style={{ alignItems: 'flex-end', gap: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: stockColor, fontFamily: 'Nunito_800ExtraBold', fontVariant: ['tabular-nums'] }}>{item.stock}</Text>
            <Text style={{ fontSize: 10, color: theme.hint }}>{item.unit}</Text>
          </View>
          {item.unit_price != null && (
            <Text style={{ fontSize: 10, color: theme.green, fontFamily: 'Nunito_600SemiBold', fontVariant: ['tabular-nums'] }}>
              ¥{item.unit_price % 1 === 0 ? item.unit_price : item.unit_price.toFixed(2)}
            </Text>
          )}
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 12,
        minHeight: 76,
        backgroundColor: theme.card,
        borderLeftWidth: isZero ? 3 : 0,
        borderLeftColor: '#DE350B',
        borderBottomWidth: 0.5,
        borderBottomColor: theme.divider,
      }}
    >
      <View style={{ width: 56, height: 56, borderRadius: 10, overflow: 'hidden', marginRight: 10, backgroundColor: '#F0F4FF', flexShrink: 0 }}>
        {item.image_url ? (
          <Image source={{ uri: item.image_url }} style={{ width: 56, height: 56 }} contentFit="cover" />
        ) : (
          <View style={{ width: 56, height: 56, alignItems: 'center', justifyContent: 'center' }}>
            <Package size={24} color="#93C5FD" />
          </View>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: theme.text }} numberOfLines={1}>{item.name}</Text>
        <Text style={{ fontSize: 11, color: theme.hint, marginTop: 2 }} numberOfLines={1}>{item.code}</Text>
        {/* 库存状况徽标 */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6, alignSelf: 'flex-start', backgroundColor: STATUS_BG[status], borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 }}>
          <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: STATUS_COLOR[status] }} />
          <Text style={{ fontSize: 10, fontWeight: '600', color: STATUS_COLOR[status] }}>{STATUS_LABEL_MAP[status]}</Text>
          {item.warning_threshold > 0 && status !== 'zero' && (
            <Text style={{ fontSize: 9, color: STATUS_COLOR[status], opacity: 0.75 }}>预警 {item.warning_threshold}</Text>
          )}
        </View>
      </View>
      {/* 右侧：库存（大号）+ 单价（突出）+ 预警/总值（次要） */}
      <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
          <Text style={{ fontSize: 22, fontWeight: '800', color: stockColor, fontFamily: 'Nunito_800ExtraBold', fontVariant: ['tabular-nums'] }}>{item.stock}</Text>
          <Text style={{ fontSize: 11, color: theme.hint }}>{item.unit}</Text>
        </View>
        {item.unit_price != null && (
          <Text style={{ fontSize: 13, fontWeight: '700', color: theme.green, fontFamily: 'Nunito_700Bold', marginTop: 2, fontVariant: ['tabular-nums'] }}>
            ¥{item.unit_price % 1 === 0 ? item.unit_price : item.unit_price.toFixed(2)}/{item.unit}
          </Text>
        )}
        {item.unit_price != null && item.stock > 0 && (
          <Text style={{ fontSize: 10, color: theme.faint, marginTop: 2 }}>
            总值 <Text style={{ fontFamily: 'Nunito_700Bold', fontVariant: ['tabular-nums'], color: '#0052CC' }}>¥{(item.unit_price * item.stock).toLocaleString('zh-CN', { maximumFractionDigits: 0 })}</Text>
          </Text>
        )}
      </View>
    </Pressable>
  );
}

function ProductSkeleton() {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 12, backgroundColor: theme.card }}>
      <Skeleton width={56} height={56} radius={10} style={{ marginRight: 10 }} />
      <View style={{ flex: 1, gap: 6 }}>
        <Skeleton width="60%" height={14} />
        <Skeleton width="40%" height={10} />
        <Skeleton width={50} height={14} radius={7} />
      </View>
    </View>
  );
}

export default function ProductsScreen() {
  const router = useRouter();
  const toast = useToast();
  const { isAdmin } = useSession();
  const theme = useTheme();
  const params = useLocalSearchParams<{ status?: string }>();
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const [activeStatus, setActiveStatus] = useState<StatusKey>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionProduct, setActionProduct] = useState<Product | null>(null);
  const [sheetAnim] = useState(new Animated.Value(0));
  // 紧凑模式（v19：盘点核对场景，单屏 15+ 条）
  const [compactMode, setCompactMode] = useState(false);
  // 登录后首次云端同步完成前显示骨架屏（避免"空数据"闪烁）
  const { online } = useSyncStatus();
  const syncDone = useSyncCompleted();
  const [syncGaveUp, setSyncGaveUp] = useState(false);
  useEffect(() => { if (!online) setSyncGaveUp(true); }, [online]);
  useEffect(() => {
    const t = setTimeout(() => setSyncGaveUp(true), 5000);
    return () => clearTimeout(t);
  }, []);
  const showSkeleton = loading || (online && !syncDone && !syncGaveUp);

  // deep link：首页点击预警/零库存卡片跳转带 status 参数
  useEffect(() => {
    if (params.status === 'warning' || params.status === 'zero' || params.status === 'normal') {
      setActiveStatus(params.status);
    }
  }, [params.status]);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    const [cats, data] = await Promise.all([getCategories(), getProducts()]);
    setCategories(cats);
    setAllProducts(data);
    setLoading(false);
    setRefreshing(false);
  }, []);

  // 云端同步完成后自动刷新列表（登录后无需手动下拉）
  useEffect(() => onSyncComplete(() => { void load(); }), [load]);

  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      const [cats, data] = await Promise.all([getCategories(), getProducts()]);
      if (!active) return;
      setCategories(cats);
      setAllProducts(data);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []));

  const catCounts = new Map<string, number>();
  for (const p of allProducts) {
    const key = p.category_id ?? '__none__';
    catCounts.set(key, (catCounts.get(key) ?? 0) + 1);
  }
  const statusCounts = { normal: 0, warning: 0, zero: 0 };
  for (const p of allProducts) statusCounts[getStockStatus(p)]++;

  const filtered = allProducts.filter((p) => {
    if (activeCat && p.category_id !== activeCat) return false;
    const st = getStockStatus(p);
    if (activeStatus !== 'all' && st !== activeStatus) return false;
    if (search) {
      const q = search.toLowerCase();
      if (!p.name.toLowerCase().includes(q) && !p.code.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const openSheet = (p: Product) => {
    haptic('light');
    setActionProduct(p);
    Animated.spring(sheetAnim, { toValue: 1, useNativeDriver: true, friction: 8 }).start();
  };
  const closeSheet = () => {
    Animated.timing(sheetAnim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setActionProduct(null));
  };

  const handleDelete = async () => {
    if (!actionProduct) return;
    const id = actionProduct.id;
    const name = actionProduct.name;
    closeSheet();
    await softDeleteProduct(id);
    toast.show(`已删除「${name}」`, 'success');
    load();
  };

  const sheetTranslate = sheetAnim.interpolate({ inputRange: [0, 1], outputRange: [300, 0] });
  const overlayOpacity = sheetAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* Header */}
      <View style={{ paddingTop: 52, paddingBottom: 10, paddingHorizontal: 14, backgroundColor: theme.card, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text }}>商品管理</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <PressableScale
              style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: '#FFF0B3', alignItems: 'center', justifyContent: 'center' }}
              onPress={() => router.push('/(app)/replenishment' as any)}
            >
              <ShoppingCart size={16} color="#FF8B00" />
            </PressableScale>
            {isAdmin && (
              <PressableScale
                style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }}
                onPress={() => router.push('/(app)/batch-import' as any)}
              >
                <Upload size={16} color={theme.sub} />
              </PressableScale>
            )}
            {isAdmin && (
              <PressableScale
                style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: '#0052CC', alignItems: 'center', justifyContent: 'center' }}
                onPress={() => router.push('/(app)/product-new' as any)}
              >
                <Plus size={16} color="#fff" />
              </PressableScale>
            )}
          </View>
        </View>
        {/* Search */}
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.muted, borderRadius: 12, paddingHorizontal: 12, marginTop: 8, gap: 8 }}>
          <Text style={{ fontSize: 14, color: theme.hint }}>🔍</Text>
          <TextInput
            style={{ flex: 1, paddingVertical: 9, fontSize: 14, color: theme.text }}
            placeholder="搜索名称、编码..."
            placeholderTextColor={theme.hint}
            value={search}
            onChangeText={setSearch}
            returnKeyType="search"
          />
          {search.length > 0 && (
            <Pressable onPress={() => setSearch('')} hitSlop={8}>
              <X size={16} color={theme.hint} />
            </Pressable>
          )}
        </View>
      </View>

      {/* 左侧分类栏 + 右侧列表区（左右并排） */}
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {/* 左侧分类竖向导航 */}
        <ScrollView
          style={{ width: 58, flexGrow: 0, flexShrink: 0, backgroundColor: theme.muted, borderRightWidth: 0.5, borderRightColor: theme.divider }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingVertical: 4 }}
        >
          {[{ id: null, name: '全部' } as any, ...categories].map((item) => {
            const isActive = activeCat === item.id;
            const count = item.id === null ? allProducts.length : catCounts.get(item.id) ?? 0;
            return (
              <PressableScale
                key={item.id ?? '__all__'}
                style={{
                  alignItems: 'center', justifyContent: 'center',
                  paddingVertical: 12, paddingHorizontal: 3,
                  backgroundColor: isActive ? theme.card : 'transparent',
                  borderLeftWidth: isActive ? 3 : 0,
                  borderLeftColor: '#0052CC',
                }}
                onPress={() => { haptic('light'); setActiveCat(item.id); }}
              >
                <Text
                  numberOfLines={2}
                  style={{ fontSize: 11, fontWeight: isActive ? '700' : '400', color: isActive ? '#0052CC' : theme.sub, textAlign: 'center', lineHeight: 15 }}
                >
                  {item.name}
                </Text>
                <Text style={{ fontSize: 10, fontFamily: 'Nunito_700Bold', color: isActive ? '#0052CC' : theme.hint, marginTop: 2 }}>{count}</Text>
              </PressableScale>
            );
          })}
        </ScrollView>

        {/* 右侧：状态筛选 + 紧凑切换 + 商品列表 */}
        <View style={{ flex: 1 }}>
        {/* 状态筛选 chips + 视图模式切换 */}
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card, borderBottomWidth: 0.5, borderBottomColor: theme.divider, paddingLeft: 10, paddingRight: 8, paddingVertical: 8, gap: 6 }}>
          {STATUS_LABELS.map((s) => {
            const count = s.key === 'all' ? allProducts.length : statusCounts[s.key as 'normal' | 'warning' | 'zero'];
            const active = activeStatus === s.key;
            return (
              <PressableScale
                key={s.key}
                style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: active ? '#0052CC' : '#F0F2F5' }}
                onPress={() => setActiveStatus(s.key)}
              >
                <Text style={{ fontSize: 11, fontWeight: '600', color: active ? '#fff' : '#6B778C' }}>
                  {s.label}{count > 0 ? ` ${count}` : ''}
                </Text>
              </PressableScale>
            );
          })}
          <View style={{ flex: 1 }} />
          <PressableScale
            style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 10, backgroundColor: compactMode ? '#DEEBFF' : theme.muted, borderWidth: 1, borderColor: compactMode ? '#0052CC' : theme.border }}
            onPress={() => {
              haptic('light');
              setCompactMode((v) => !v);
            }}
          >
            {compactMode ? <List size={13} color="#0052CC" /> : <Grid2x2 size={13} color={theme.sub} />}
            <Text style={{ fontSize: 11, fontWeight: '600', color: compactMode ? '#0052CC' : theme.sub }}>{compactMode ? '紧凑' : '大图'}</Text>
          </PressableScale>
        </View>

          {showSkeleton ? (
            <FlatList
              data={[1, 2, 3, 4, 5]}
              keyExtractor={(i) => String(i)}
              renderItem={() => <ProductSkeleton />}
            />
          ) : (
            <FlatList
              data={filtered}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <ProductRow
                  item={item}
                  compact={compactMode}
                  onPress={() => router.push(`/(app)/product-edit?id=${item.id}` as any)}
                  onLongPress={() => openSheet(item)}
                />
              )}
              contentInsetAdjustmentBehavior="automatic"
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#0052CC" />}
              ListEmptyComponent={
                <EmptyState
                  icon={Package}
                  title="暂无商品"
                  description={isAdmin ? "点击右上角 + 添加第一个商品" : "暂无商品，请联系管理员添加"}
                  actionLabel={isAdmin ? '新增商品' : undefined}
                  onAction={isAdmin ? () => router.push('/(app)/product-new' as any) : undefined}
                />
              }
              ListFooterComponent={<View style={{ height: 40 }} />}
            />
          )}
        </View>   {/* 右侧 flex:1 */}
      </View>   {/* 左右并排外层 */}

      {/* 长按快捷菜单 ActionSheet */}
      {actionProduct && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', zIndex: 100 }}>
          <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(9,30,66,0.4)', opacity: overlayOpacity }}>
            <Pressable style={{ flex: 1 }} onPress={closeSheet} />
          </Animated.View>
          <Animated.View style={{ backgroundColor: theme.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 32, transform: [{ translateY: sheetTranslate }] }}>
            <View style={{ alignItems: 'center', paddingVertical: 12 }}>
              <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: '#DFE1E6' }} />
            </View>
            <Text style={{ fontSize: 15, fontWeight: '700', color: theme.text, paddingHorizontal: 20, marginBottom: 8 }} numberOfLines={1}>
              {actionProduct.name}
            </Text>
            {[
              { label: '编辑商品', Icon: Pencil, color: '#0052CC', adminOnly: true, onPress: () => { const id = actionProduct.id; closeSheet(); router.push(`/(app)/product-edit?id=${id}` as any); } },
              { label: '入库', Icon: ArrowDownCircle, color: theme.green, adminOnly: false, onPress: () => { const id = actionProduct.id; closeSheet(); router.push(`/(app)/inbound?productId=${id}` as any); } },
              { label: '出库', Icon: ArrowUpCircle, color: '#FF8B00', adminOnly: false, onPress: () => { const id = actionProduct.id; closeSheet(); router.push(`/(app)/outbound?productId=${id}` as any); } },
              { label: '删除', Icon: Trash2, color: '#DE350B', adminOnly: true, onPress: handleDelete },
            ].filter((a) => !a.adminOnly || isAdmin).map(({ label, Icon, color, onPress }) => (
              <PressableScale key={label} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 14 }}>
                <Icon size={20} color={color} />
                <Text style={{ fontSize: 15, fontWeight: '500', color: theme.text }}>{label}</Text>
              </PressableScale>
            ))}
          </Animated.View>
        </View>
      )}
    </View>
  );
}