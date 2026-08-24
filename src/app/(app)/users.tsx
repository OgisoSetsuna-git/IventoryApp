/**
 * 用户管理页（仅管理员可访问）
 * 展示全部用户，允许切换角色（仓管员 ↔ 管理员）。
 */
import { useState, useCallback } from 'react';
import {
  View, Text, FlatList, ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { X, Shield, ChevronDown } from 'lucide-react-native';
import { Image } from 'expo-image';
import { supabase } from '@/client/supabase';
import { useSession } from '@/ctx';
import { PressableScale } from '@/components/ui/pressable-scale';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/components/ui/toast';
import { useTheme } from '@/lib/use-theme';

type UserItem = {
  id: string;
  username: string | null;
  display_name: string | null;
  email: string | null;
  avatar_url: string | null;
  role: 'user' | 'admin';
  created_at: string;
};

export default function UsersScreen() {
  const router = useRouter();
  const toast = useToast();
  const theme = useTheme();
  const { session, refreshProfile } = useSession();
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingUser, setPendingUser] = useState<UserItem | null>(null);
  const [saving, setSaving] = useState(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const { data, error } = await supabase.rpc('get_all_profiles');
      if (!active) return;
      if (error) {
        toast.show('加载失败: ' + error.message, 'error');
      } else {
        setUsers((data ?? []) as UserItem[]);
      }
      setLoading(false);
    })();
    return () => { active = false; };
  }, []));

  const confirmToggleRole = async () => {
    if (!pendingUser) return;
    setSaving(true);
    const newRole: 'user' | 'admin' = pendingUser.role === 'admin' ? 'user' : 'admin';
    const { error } = await supabase.rpc('update_user_role', {
      target_user_id: pendingUser.id,
      new_role: newRole,
    });
    setSaving(false);
    setPendingUser(null);
    if (error) {
      toast.show('修改失败: ' + error.message, 'error');
    } else {
      setUsers((prev) => prev.map((u) =>
        u.id === pendingUser.id ? { ...u, role: newRole } : u
      ));
      // 若修改的是当前登录账号，刷新全局角色状态
      if (pendingUser.id === session?.user?.id) refreshProfile();
      toast.show('角色已更新', 'success');
    }
  };

  const newRoleLabel = pendingUser?.role === 'admin' ? '仓管员' : '管理员';
  const userName = pendingUser?.display_name || pendingUser?.username || '用户';

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 头部 */}
      <View style={{
        paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16,
        backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12,
        shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6,
      }}>
        <PressableScale
          style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }}
          onPress={() => router.back()}
        >
          <X size={18} color={theme.primary} />
        </PressableScale>
        <Shield size={20} color="#6554C0" />
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, fontFamily: 'Outfit_700Bold' }}>
          用户管理
        </Text>
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={theme.primary} />
        </View>
      ) : (
        <FlatList
          data={users}
          keyExtractor={(item) => item.id}
          contentInsetAdjustmentBehavior="automatic"
          ListHeaderComponent={
            <Text style={{
              fontSize: 12, color: theme.hint, paddingHorizontal: 16,
              paddingVertical: 12, fontWeight: '600', letterSpacing: 0.5,
            }}>
              共 {users.length} 名用户 · 点击角色标签切换权限
            </Text>
          }
          ListFooterComponent={<View style={{ height: 40 }} />}
          ItemSeparatorComponent={() => (
            <View style={{ height: 0.5, backgroundColor: theme.divider, marginLeft: 72 }} />
          )}
          renderItem={({ item }) => {
            const isAdminUser = item.role === 'admin';
            const name = item.display_name || item.username ||
              item.email?.split('@')[0] || '用户';
            const initials = name.slice(0, 1).toUpperCase();
            const isSelf = item.id === session?.user?.id;

            return (
              <View style={{
                flexDirection: 'row', alignItems: 'center',
                paddingHorizontal: 16, paddingVertical: 13,
                backgroundColor: theme.card,
              }}>
                {/* 头像 */}
                <View style={{
                  width: 44, height: 44, borderRadius: 22,
                  overflow: 'hidden', backgroundColor: theme.muted,
                  alignItems: 'center', justifyContent: 'center', marginRight: 12,
                }}>
                  {item.avatar_url ? (
                    <Image source={{ uri: item.avatar_url }} style={{ width: 44, height: 44 }} contentFit="cover" />
                  ) : (
                    <Text style={{ fontSize: 18, fontWeight: '700', color: theme.hint }}>{initials}</Text>
                  )}
                </View>

                {/* 名称 + 邮箱 */}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ fontSize: 15, fontWeight: '600', color: theme.text, fontFamily: 'Outfit_600SemiBold' }} numberOfLines={1}>
                      {name}
                    </Text>
                    {isSelf && (
                      <Text style={{
                        fontSize: 10, color: theme.hint,
                        backgroundColor: theme.muted, borderRadius: 4,
                        paddingHorizontal: 5, paddingVertical: 1,
                      }}>
                        本人
                      </Text>
                    )}
                  </View>
                  <Text style={{ fontSize: 12, color: theme.hint, marginTop: 2 }} numberOfLines={1}>
                    {item.email ?? ''}
                  </Text>
                </View>

                {/* 角色标签 */}
                <PressableScale
                  onPress={() => setPendingUser(item)}
                  style={{
                    flexDirection: 'row', alignItems: 'center', gap: 4,
                    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12,
                    backgroundColor: isAdminUser ? '#EAE6FF' : theme.muted,
                  }}
                >
                  <Shield size={12} color={isAdminUser ? '#6554C0' : theme.hint} />
                  <Text style={{ fontSize: 12, fontWeight: '600', color: isAdminUser ? '#6554C0' : theme.sub }}>
                    {isAdminUser ? '管理员' : '仓管员'}
                  </Text>
                  <ChevronDown size={12} color={isAdminUser ? '#6554C0' : theme.hint} />
                </PressableScale>
              </View>
            );
          }}
        />
      )}

      {/* 角色切换确认弹窗 */}
      <AlertDialog open={!!pendingUser} onOpenChange={(open) => !open && setPendingUser(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>切换角色</AlertDialogTitle>
            <AlertDialogDescription>
              {`将「${userName}」的角色改为${newRoleLabel}？\n`}
              {newRoleLabel === '仓管员'
                ? '该用户将失去商品管理和用户管理权限。'
                : '该用户将获得完整管理员权限，包括商品管理、用户管理。'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              <Text>取消</Text>
            </AlertDialogCancel>
            <AlertDialogAction onPress={confirmToggleRole} disabled={saving}>
              {saving
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text>确认修改</Text>}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </View>
  );
}
