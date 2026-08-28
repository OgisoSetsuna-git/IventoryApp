import { useFocusEffect, useRouter } from 'expo-router';
import { CheckCircle, Package, RotateCcw, Trash2, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { getDeletedProducts, restoreProduct } from '@/lib/database';
import { useTheme } from '@/lib/use-theme';
import type { Product } from '@/types';

function daysUntilPurge(deletedAt: string | null): number {
  if (!deletedAt) return 0;
  const deleted = new Date(deletedAt.replace(' ', 'T') + 'Z');
  const purgeDate = new Date(deleted.getTime() + 30 * 24 * 60 * 60 * 1000);
  const remaining = Math.ceil((purgeDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  return Math.max(0, remaining);
}

export default function DeletedProductsScreen() {
  const theme = useTheme();

  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [restoring, setRestoring] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    (async () => {
      setLoading(true);
      setProducts(await getDeletedProducts());
      setLoading(false);
    })();
  }, []));

  const handleRestore = async (id: string) => {
    setRestoring(id);
    await restoreProduct(id);
    setProducts((prev) => prev.filter((p) => p.id !== id));
    setRestoring(null);
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* Header */}
      <View style={{ backgroundColor: theme.card, paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <Pressable style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color={theme.primary} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text }}>已删除商品</Text>
          <Text style={{ fontSize: 12, color: theme.sub, marginTop: 2 }}>30天内可恢复 · {products.length} 件</Text>
        </View>
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={theme.primary} size="large" />
        </View>
      ) : (
        <FlatList
          data={products}
          keyExtractor={(item) => item.id}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingTop: 16, paddingBottom: 40 }}
          renderItem={({ item }) => {
            const days = daysUntilPurge(item.deleted_at);
            const urgent = days <= 3;
            const medium = days <= 7;
            const badgeColor = urgent ? '#FF4D4F' : medium ? '#FA8C16' : theme.hint;
            const badgeBg = urgent ? '#FFF1F0' : medium ? '#FFF7E6' : theme.muted;
            return (
              <View style={{ marginHorizontal: 16, marginBottom: 12, backgroundColor: theme.card, borderRadius: 16, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6, overflow: 'hidden' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 16, gap: 12 }}>
                  <View style={{ width: 44, height: 44, backgroundColor: theme.muted, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
                    <Package size={20} color={theme.hint} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ color: theme.text, fontSize: 14, fontWeight: '600', textDecorationLine: 'line-through', opacity: 0.5 }}>{item.name}</Text>
                    <Text style={{ color: theme.sub, fontSize: 12 }}>{item.code}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
                      <Trash2 size={10} color={badgeColor} />
                      <View style={{ borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: badgeBg }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: badgeColor }}>
                          {days > 0 ? `${days}天后清除` : '即将清除'}
                        </Text>
                      </View>
                    </View>
                  </View>
                  <Pressable
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: theme.primaryBg, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 }}
                    onPress={() => handleRestore(item.id)}
                    disabled={restoring === item.id}
                    accessibilityLabel={`恢复${item.name}`}
                  >
                    {restoring === item.id
                      ? <ActivityIndicator size="small" color={theme.primary} />
                      : <>
                          <RotateCcw size={13} color={theme.primary} />
                          <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>恢复</Text>
                        </>}
                  </Pressable>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 96, gap: 12 }}>
              <View style={{ width: 80, height: 80, backgroundColor: theme.greenBg, borderRadius: 40, alignItems: 'center', justifyContent: 'center' }}>
                <CheckCircle size={40} color={theme.green} />
              </View>
              <Text style={{ color: theme.text, fontSize: 16, fontWeight: '600', marginTop: 4 }}>回收站为空</Text>
              <Text style={{ color: theme.sub, fontSize: 14 }}>没有已删除的商品</Text>
            </View>
          }
        />
      )}
    </View>
  );
}
