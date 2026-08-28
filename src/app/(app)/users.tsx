/**
 * 用户管理页（仅管理员可访问）
 * 展示全部用户，允许切换角色（仓管员 ↔ 管理员）。
 */

import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronDown, KeyRound, Shield, Trash2, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import {ActivityIndicator, FlatList, Modal,Pressable, Text, TextInput, 
  View, 
} from 'react-native';
import { supabase } from '@/client/supabase';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/ctx';
import { translateError } from '@/lib/errors';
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
        toast.show('加载失败: ' + translateError(error.message), 'error');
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
      toast.show('修改失败: ' + translateError(error.message), 'error');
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

  // ---- 管理员重置密码 ----
  const [resetUser, setResetUser] = useState<UserItem | null>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [resetSaving, setResetSaving] = useState(false);
  const [resetError, setResetError] = useState('');

  const handleResetPassword = async () => {
    if (!resetUser) return;
    setResetError('');
    if (!resetPwd || resetPwd.length < 6) { setResetError('密码至少 6 位'); return; }
    setResetSaving(true);
    const { error } = await supabase.rpc('admin_reset_password', {
      target_user_id: resetUser.id,
      new_password: resetPwd,
    });
    setResetSaving(false);
    if (error) {
      setResetError(translateError(error.message));
    } else {
      setResetUser(null);
      setResetPwd('');
      toast.show(`已重置「${userName}」的密码`, 'success');
    }
  };

  // ---- 管理员删除用户（删除后该账号无法再登录） ----
  const [deleteUser, setDeleteUser] = useState<UserItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleDeleteUser = async () => {
    if (!deleteUser) return;
    setDeleting(true);
    const { error } = await supabase.rpc('admin_delete_user', {
      target_user_id: deleteUser.id,
    });
    setDeleting(false);
    if (error) {
      toast.show('删除失败: ' + translateError(error.message), 'error');
      setDeleteUser(null);
    } else {
      const name = deleteUser.display_name || deleteUser.username || deleteUser.email?.split('@')[0] || '用户';
      setUsers((prev) => prev.filter((u) => u.id !== deleteUser.id));
      setDeleteUser(null);
      toast.show(`已删除用户「${name}」`, 'success');
    }
  };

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
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, fontFamily: 'Nunito_700Bold' }}>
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
                    <Text style={{ fontSize: 15, fontWeight: '600', color: theme.text, fontFamily: 'Nunito_600SemiBold' }} numberOfLines={1}>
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

                {/* 重置密码 */}
                <PressableScale
                  onPress={() => { setResetError(''); setResetPwd(''); setResetUser(item); }}
                  style={{
                    flexDirection: 'row', alignItems: 'center', gap: 4,
                    paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10,
                    backgroundColor: theme.muted, marginLeft: 8,
                  }}
                >
                  <KeyRound size={13} color={theme.sub} />
                </PressableScale>

                {/* 删除用户（不能删除自己） */}
                {!isSelf && (
                  <PressableScale
                    onPress={() => setDeleteUser(item)}
                    style={{
                      flexDirection: 'row', alignItems: 'center', gap: 4,
                      paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10,
                      backgroundColor: '#FFEBE6', marginLeft: 8,
                    }}
                  >
                    <Trash2 size={13} color="#DE350B" />
                  </PressableScale>
                )}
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

      {/* 重置密码弹窗 */}
      <Modal visible={!!resetUser} transparent animationType="fade" onRequestClose={() => setResetUser(null)}>        <Pressable style={{ flex: 1, backgroundColor: 'rgba(9,30,66,0.45)', justifyContent: 'center', paddingHorizontal: 28 }} onPress={() => setResetUser(null)}>
          <Pressable style={{ backgroundColor: theme.card, borderRadius: 18, padding: 20 }} onPress={(e) => e.stopPropagation()}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: '#6554C018', alignItems: 'center', justifyContent: 'center' }}>
                <KeyRound size={18} color="#6554C0" />
              </View>
              <Text style={{ fontSize: 17, fontWeight: '700', color: theme.text, fontFamily: 'Nunito_700Bold' }}>重置密码</Text>
            </View>
            <Text style={{ fontSize: 13, color: theme.sub, lineHeight: 20, marginBottom: 12 }}>
              为「{resetUser?.display_name || resetUser?.username || '该用户'}」设置新密码。重置后该用户需使用新密码登录。
            </Text>
            <TextInput
              style={{ backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: theme.text, marginBottom: 8 }}
              secureTextEntry value={resetPwd} onChangeText={setResetPwd} placeholder="请输入新密码（至少 6 位）" placeholderTextColor={theme.hint} />
            {!!resetError && <Text style={{ fontSize: 12, color: '#DE350B', marginBottom: 8 }}>{resetError}</Text>}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <PressableScale style={{ flex: 1, backgroundColor: theme.muted, paddingVertical: 12, borderRadius: 12, alignItems: 'center' }} onPress={() => setResetUser(null)}>
                <Text style={{ color: theme.sub, fontWeight: '600', fontFamily: 'Nunito_600SemiBold' }}>取消</Text>
              </PressableScale>
              <PressableScale style={{ flex: 1.4, backgroundColor: '#0052CC', paddingVertical: 12, borderRadius: 12, alignItems: 'center' }} onPress={handleResetPassword} disabled={resetSaving}>
                {resetSaving
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={{ color: '#fff', fontWeight: '700', fontFamily: 'Nunito_700Bold' }}>确认重置</Text>}
              </PressableScale>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* 删除用户确认弹窗 */}
      <AlertDialog open={!!deleteUser} onOpenChange={(open) => !open && setDeleteUser(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除用户</AlertDialogTitle>
            <AlertDialogDescription>
              {`确定要删除「${deleteUser?.display_name || deleteUser?.username || deleteUser?.email?.split('@')[0] || '该用户'}」吗？\n`}
              删除后该账号将无法再登录，其历史操作日志会保留。此操作不可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              <Text style={{ color: '#172B4D', fontWeight: '700' }}>取消</Text>
            </AlertDialogCancel>
            <AlertDialogAction onPress={handleDeleteUser} disabled={deleting} style={{ backgroundColor: '#DE350B' }}>
              {deleting
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={{ color: '#fff', fontWeight: '700' }}>确认删除</Text>}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </View>
  );
}
