import { useState, useCallback } from 'react';
import { View, Text, Pressable, FlatList, ActivityIndicator } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { X, RotateCcw, Package, Trash2, CheckCircle } from 'lucide-react-native';
import { getDeletedProducts, restoreProduct } from '@/lib/database';
import type { Product } from '@/types';
import { useTheme } from '@/lib/use-theme';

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
    <View className="flex-1 bg-background">
      {/* Header */}
      <View className="bg-card pt-14 pb-4 px-4 flex-row items-center gap-3 shadow-sm shadow-black/5">
        <Pressable className="w-9 h-9 bg-muted rounded-xl items-center justify-center active:opacity-70" onPress={() => router.back()}>
          <X size={18} color="#1677FF" />
        </Pressable>
        <View className="flex-1">
          <Text className="text-xl font-bold text-foreground">已删除商品</Text>
          <Text className="text-xs text-muted-foreground mt-0.5">30天内可恢复 · {products.length} 件</Text>
        </View>
      </View>

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#1677FF" size="large" />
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
            const badgeBg = urgent ? '#FFF1F0' : medium ? '#FFF7E6' : '#F5F5F5';
            return (
              <View className="mx-4 mb-3 bg-card rounded-2xl shadow-sm shadow-black/5 overflow-hidden">
                <View className="flex-row items-center px-4 py-4 gap-3">
                  <View className="w-11 h-11 bg-muted rounded-xl items-center justify-center">
                    <Package size={20} color="#9CA3AF" />
                  </View>
                  <View className="flex-1 gap-0.5">
                    <Text className="text-foreground text-sm font-semibold line-through opacity-50">{item.name}</Text>
                    <Text className="text-muted-foreground text-xs">{item.code}</Text>
                    <View className="flex-row items-center gap-1 mt-1">
                      <Trash2 size={10} color={badgeColor} />
                      <View className="rounded-full px-2 py-0.5" style={{ backgroundColor: badgeBg }}>
                        <Text className="text-xs font-semibold" style={{ color: badgeColor }}>
                          {days > 0 ? `${days}天后清除` : '即将清除'}
                        </Text>
                      </View>
                    </View>
                  </View>
                  <Pressable
                    className="flex-row items-center gap-1.5 bg-blue-50 px-3 py-2.5 rounded-xl active:opacity-70"
                    onPress={() => handleRestore(item.id)}
                    disabled={restoring === item.id}
                    accessibilityLabel={`恢复${item.name}`}
                  >
                    {restoring === item.id
                      ? <ActivityIndicator size="small" color="#1677FF" />
                      : <>
                          <RotateCcw size={13} color="#1677FF" />
                          <Text className="text-primary text-xs font-bold">恢复</Text>
                        </>}
                  </Pressable>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center py-24 gap-3">
              <View className="w-20 h-20 bg-green-50 rounded-full items-center justify-center">
                <CheckCircle size={40} color="#22C55E" />
              </View>
              <Text className="text-foreground text-base font-semibold mt-1">回收站为空</Text>
              <Text className="text-muted-foreground text-sm">没有已删除的商品</Text>
            </View>
          }
        />
      )}
    </View>
  );
}
