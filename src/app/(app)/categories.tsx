import { useFocusEffect, useRouter } from 'expo-router';
import { Check, Pencil, Plus, Search, Trash2, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, Text, TextInput, View } from 'react-native';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
  /** 待确认删除的分类（防止误删） */
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);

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
    setDeleting(true);
    try {
      await deleteCategory(id);
      await reload();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredCategories = q ? categories.filter((c) => c.name.toLowerCase().includes(q)) : categories;

  return (
    <KeyboardAvoidingView
      behavior={process.env.EXPO_OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1, backgroundColor: theme.bg }}
    >
      {/* Header */}
      <View style={{ backgroundColor: theme.card, paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <Pressable style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color={theme.primary} />
        </Pressable>
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, flex: 1 }}>分类管理</Text>
        <Pressable
          style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center' }}
          onPress={() => { setShowAdd(true); setError(''); }}
        >
          <Plus size={18} color="#fff" />
        </Pressable>
      </View>

      {/* 分类搜索 */}
      <View style={{ marginHorizontal: 16, marginTop: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: theme.muted, borderRadius: 12, paddingHorizontal: 12, gap: 8 }}>
        <Search size={15} color={theme.hint} />
        <TextInput
          style={{ flex: 1, paddingVertical: 10, fontSize: 14, color: theme.text }}
          placeholder="搜索分类..."
          placeholderTextColor={theme.hint}
          value={search}
          onChangeText={setSearch}
          returnKeyType="search"
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch('')} hitSlop={8} style={{ padding: 4 }}>
            <X size={14} color={theme.hint} />
          </Pressable>
        )}
      </View>

      {/* Add new category */}
      {showAdd && (
        <View style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: theme.card, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 8, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
          <TextInput
            style={{ flex: 1, color: theme.text, fontSize: 16, fontWeight: '500' }}
            placeholder="输入分类名称..."
            placeholderTextColor={theme.hint}
            value={newName}
            onChangeText={setNewName}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={handleAdd}
          />
          <Pressable onPress={() => { setShowAdd(false); setNewName(''); setError(''); }} style={{ padding: 6 }}>
            <X size={16} color={theme.hint} />
          </Pressable>
          <Pressable style={{ backgroundColor: theme.primary, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 8 }} onPress={handleAdd}>
            <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>添加</Text>
          </Pressable>
        </View>
      )}

      {!!error && (
        <View style={{ marginHorizontal: 16, marginTop: 8, backgroundColor: '#FFF1F0', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 8, borderLeftWidth: 4, borderLeftColor: '#DE350B' }}>
          <Text style={{ color: '#DE350B', fontSize: 12 }}>{error}</Text>
        </View>
      )}

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={theme.primary} size="large" />
        </View>
      ) : (
        <FlatList
          data={filteredCategories}
          keyExtractor={(item) => item.id}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingTop: 16, paddingBottom: 40 }}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', paddingVertical: 80, gap: 12 }}>
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }}>
                <Plus size={28} color={theme.hint} />
              </View>
              <Text style={{ color: theme.text, fontWeight: '600', fontSize: 16 }}>
                {q ? '未找到相关分类' : '暂无分类'}
              </Text>
              <Text style={{ color: theme.sub, fontSize: 14 }}>
                {q ? '换个关键词试试' : '点击右上角 + 新建分类'}
              </Text>
            </View>
          }
          renderItem={({ item, index }) => {
            const colors = ['#1677FF', '#7C3AED', '#059669', '#D97706', '#DC2626', '#0891B2'];
            const dotColor = colors[index % colors.length];
            return (
              <View style={{ marginHorizontal: 16, backgroundColor: theme.card, borderRadius: 16, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6, marginTop: index > 0 ? 12 : 0, overflow: 'hidden' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 16, gap: 12 }}>
                  {/* Colored indicator */}
                  <View style={{ width: 32, height: 32, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: dotColor + '18' }}>
                    <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: dotColor }} />
                  </View>

                  {editingId === item.id ? (
                    <>
                      <TextInput
                        style={{ flex: 1, color: theme.text, fontSize: 16, fontWeight: '500' }}
                        value={editName}
                        onChangeText={setEditName}
                        autoFocus
                        returnKeyType="done"
                        onSubmitEditing={() => handleUpdate(item.id)}
                      />
                      <Pressable style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => setEditingId(null)}>
                        <X size={14} color={theme.hint} />
                      </Pressable>
                      <Pressable style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center' }} onPress={() => handleUpdate(item.id)}>
                        <Check size={14} color="#fff" />
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <Text style={{ flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' }}>{item.name}</Text>
                      <Pressable
                        style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }}
                        onPress={() => { setEditingId(item.id); setEditName(item.name); setError(''); }}
                        accessibilityLabel={`编辑${item.name}`}
                      >
                        <Pencil size={14} color={theme.sub} />
                      </Pressable>
                      <Pressable
                        style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: '#FFEBE6', alignItems: 'center', justifyContent: 'center', marginLeft: 4 }}
                        onPress={() => setDeleteTarget(item)}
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

      {/* 删除分类确认（防止误删） */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open && !deleting) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除分类</AlertDialogTitle>
            <AlertDialogDescription>
              确定删除分类「{deleteTarget?.name ?? ''}」？{'\n'}
              该分类下存在商品时将无法删除；删除后可在商品列表中继续使用，不会影响已有商品。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel><Text>取消</Text></AlertDialogCancel>
            <AlertDialogAction
              style={{ backgroundColor: '#DE350B' }}
              disabled={deleting}
              onPress={() => deleteTarget && handleDelete(deleteTarget.id)}
            >
              <Text style={{ color: '#fff' }}>{deleting ? '删除中...' : '删除'}</Text>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </KeyboardAvoidingView>
  );
}
