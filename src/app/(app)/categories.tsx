import { useFocusEffect, useRouter } from 'expo-router';
import { Check, Pencil, Plus, Search, Trash2, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import {ActivityIndicator,FlatList, 
  KeyboardAvoidingView,Pressable, Text, TextInput, 
  View, 
} from 'react-native';
import { createCategory, deleteCategory, getCategories, updateCategory } from '@/lib/database';
import { useTheme } from '@/lib/use-theme';
import type { Category } from '@/types';

export default function CategoriesScreen() {
  const theme = useTheme();

  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [newName, setNewName] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const reload = async () => {
    setCategories(await getCategories());
    setLoading(false);
  };

  useFocusEffect(useCallback(() => { setLoading(true); reload(); }, []));

  const handleAdd = async () => {
    if (!newName.trim()) return;
    setError('');
    try {
      await createCategory(newName.trim());
      setNewName('');
      setShowAdd(false);
      await reload();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleUpdate = async (id: string) => {
    if (!editName.trim()) return;
    setError('');
    try {
      await updateCategory(id, editName.trim());
      setEditingId(null);
      await reload();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleDelete = async (id: string) => {
    setError('');
    try {
      await deleteCategory(id);
      await reload();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredCategories = q ? categories.filter((c) => c.name.toLowerCase().includes(q)) : categories;

  return (
    <KeyboardAvoidingView
      behavior={process.env.EXPO_OS === 'ios' ? 'padding' : 'height'}
      className="flex-1 bg-background"
    >
      {/* Header */}
      <View className="bg-card pt-14 pb-4 px-4 flex-row items-center gap-3 shadow-sm shadow-black/5">
        <Pressable className="w-9 h-9 bg-muted rounded-xl items-center justify-center active:opacity-70" onPress={() => router.back()}>
          <X size={18} color="#1677FF" />
        </Pressable>
        <Text className="text-xl font-bold text-foreground flex-1">分类管理</Text>
        <Pressable
          className="w-9 h-9 bg-primary rounded-xl items-center justify-center active:opacity-80"
          onPress={() => { setShowAdd(true); setError(''); }}
        >
          <Plus size={18} color="#fff" />
        </Pressable>
      </View>

      {/* 分类搜索 */}
      <View className="mx-4 mt-3 flex-row items-center bg-muted rounded-xl px-3 gap-2">
        <Search size={15} color="#9CA3AF" />
        <TextInput
          className="flex-1 py-2.5 text-sm text-foreground"
          placeholder="搜索分类..."
          placeholderTextColor="#9CA3AF"
          value={search}
          onChangeText={setSearch}
          returnKeyType="search"
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch('')} hitSlop={8} className="p-1">
            <X size={14} color="#9CA3AF" />
          </Pressable>
        )}
      </View>

      {/* Add new category */}
      {showAdd && (
        <View className="mx-4 mt-4 bg-card rounded-2xl px-4 py-3 flex-row items-center gap-2 shadow-sm shadow-black/5">
          <TextInput
            className="flex-1 text-foreground text-base font-medium"
            placeholder="输入分类名称..."
            placeholderTextColor="#9CA3AF"
            value={newName}
            onChangeText={setNewName}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={handleAdd}
          />
          <Pressable onPress={() => { setShowAdd(false); setNewName(''); setError(''); }} className="p-1.5">
            <X size={16} color="#9CA3AF" />
          </Pressable>
          <Pressable className="bg-primary rounded-xl px-4 py-2" onPress={handleAdd}>
            <Text className="text-white text-sm font-bold">添加</Text>
          </Pressable>
        </View>
      )}

      {!!error && (
        <View className="mx-4 mt-2 bg-red-50 rounded-xl px-4 py-2 border-l-4 border-destructive">
          <Text className="text-destructive text-xs">{error}</Text>
        </View>
      )}

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#1677FF" size="large" />
        </View>
      ) : (
        <FlatList
          data={filteredCategories}
          keyExtractor={(item) => item.id}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingTop: 16, paddingBottom: 40 }}
          ListEmptyComponent={
            <View className="items-center py-20 gap-3">
              <View className="w-16 h-16 rounded-full bg-muted items-center justify-center">
                <Plus size={28} color="#9CA3AF" />
              </View>
              <Text className="text-foreground font-semibold text-base">
                {q ? '未找到相关分类' : '暂无分类'}
              </Text>
              <Text className="text-muted-foreground text-sm">
                {q ? '换个关键词试试' : '点击右上角 + 新建分类'}
              </Text>
            </View>
          }
          renderItem={({ item, index }) => {
            const colors = ['#1677FF', '#7C3AED', '#059669', '#D97706', '#DC2626', '#0891B2'];
            const dotColor = colors[index % colors.length];
            return (
              <View className={`mx-4 bg-card rounded-2xl shadow-sm shadow-black/5 ${index > 0 ? 'mt-3' : ''} overflow-hidden`}>
                <View className="flex-row items-center px-4 py-4 gap-3">
                  {/* Colored indicator */}
                  <View className="w-8 h-8 rounded-xl items-center justify-center" style={{ backgroundColor: dotColor + '18' }}>
                    <View className="w-3 h-3 rounded-full" style={{ backgroundColor: dotColor }} />
                  </View>

                  {editingId === item.id ? (
                    <>
                      <TextInput
                        className="flex-1 text-foreground text-base font-medium"
                        value={editName}
                        onChangeText={setEditName}
                        autoFocus
                        returnKeyType="done"
                        onSubmitEditing={() => handleUpdate(item.id)}
                      />
                      <Pressable className="w-8 h-8 rounded-lg bg-muted items-center justify-center" onPress={() => setEditingId(null)}>
                        <X size={14} color="#9CA3AF" />
                      </Pressable>
                      <Pressable className="w-8 h-8 rounded-lg bg-primary items-center justify-center" onPress={() => handleUpdate(item.id)}>
                        <Check size={14} color="#fff" />
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <Text className="flex-1 text-foreground text-base font-semibold">{item.name}</Text>
                      <Pressable
                        className="w-8 h-8 rounded-lg bg-muted items-center justify-center active:opacity-70"
                        onPress={() => { setEditingId(item.id); setEditName(item.name); setError(''); }}
                        accessibilityLabel={`编辑${item.name}`}
                      >
                        <Pencil size={14} color={theme.sub} />
                      </Pressable>
                      <Pressable
                        className="w-8 h-8 rounded-lg bg-red-50 items-center justify-center ml-1 active:opacity-70"
                        onPress={() => handleDelete(item.id)}
                        accessibilityLabel={`删除${item.name}`}
                      >
                        <Trash2 size={14} color="#FF4D4F" />
                      </Pressable>
                    </>
                  )}
                </View>
              </View>
            );
          }}
        />
      )}
    </KeyboardAvoidingView>
  );
}
