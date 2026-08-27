import { fetch } from 'expo/fetch';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import type { RelativePathString } from 'expo-router';
import { useRouter } from 'expo-router';
import {Bell, 
  Camera, CheckCircle2,
  ChevronRight, Database, HelpCircle, ImageIcon, Info, KeyRound, LogOut, Moon, Package, Shield, Tag, Trash2, User, Users,WifiOff, 
} from 'lucide-react-native';
import { useState } from 'react';
import {ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput,
  View, 
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '@/client/supabase';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/ctx';
import { translateError } from '@/lib/errors';
import { useSyncStatus } from '@/lib/sync';
import { useTheme } from '@/lib/use-theme';

const BUCKET = 'appduakrzait3b5_avatars_images';


async function compressAvatar(uri: string, mimeType?: string, width?: number) {
  const format = mimeType === 'image/png' ? SaveFormat.PNG : SaveFormat.JPEG;
  const ctx = ImageManipulator.manipulate(uri);
  if (width && width > 300) ctx.resize({ width: 300 });
  const ref = await ctx.renderAsync();
  const result = await ref.saveAsync({ compress: 0.6, format });
  return { uri: result.uri, mimeType: format === SaveFormat.PNG ? 'image/png' : 'image/jpeg' };
}

async function uploadAvatar(uri: string, path: string, mimeType: string) {
  const res = await fetch(uri);
  const buf = await res.arrayBuffer();
  const { data, error } = await supabase.storage.from(BUCKET).upload(path, buf, { contentType: mimeType, upsert: true });
  if (error) throw new Error(error.message);
  return data;
}

const ADMIN_ACTIONS = [
  { id: 'categories', label: '分类管理', Icon: Tag, color: '#0052CC', route: '/(app)/categories' },
  { id: 'users', label: '用户管理', Icon: Users, color: '#6554C0', route: '/(app)/users' },
  { id: 'batch', label: '批量导入商品', Icon: Package, color: '#059669', route: '/(app)/batch-import' },
  { id: 'deleted', label: '已删除商品', Icon: Trash2, color: '#FF8B00', route: '/(app)/deleted-products' },
] as const;

const SETTINGS_ACTIONS = [
  { id: 'notify', label: '消息通知', Icon: Bell, color: '#0052CC', route: '/(app)/settings/notifications' },
  { id: 'theme', label: '外观设置', Icon: Moon, color: '#6554C0', route: '/(app)/settings/appearance' },
  { id: 'backup', label: '数据备份', Icon: Database, color: '#059669', route: '/(app)/settings/backup' },
  { id: 'help', label: '帮助反馈', Icon: HelpCircle, color: '#FF8B00', route: '/(app)/settings/help' },
  { id: 'about', label: '关于', Icon: Info, color: '#94A3B8', route: '/(app)/settings/about' },
] as const;

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { session, profile: ctxProfile, isAdmin, refreshProfile } = useSession();
  const userId = session?.user?.id ?? '';

  // 同步状态（联网实时同步 / 离线暂存条数）
  const { online, pending: pendingSync, syncing, lastSyncAt } = useSyncStatus();
  // 头像乐观更新：上传成功后立即显示新 URL，context 异步刷新
  const [localAvatarUrl, setLocalAvatarUrl] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [showSignOut, setShowSignOut] = useState(false);

  // ---- 修改密码 ----
  const [showPwd, setShowPwd] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdError, setPwdError] = useState('');

  const handleChangePassword = async () => {
    setPwdError('');
    if (!oldPwd || !newPwd || !confirmPwd) { setPwdError('请填写完整'); return; }
    if (newPwd.length < 6) { setPwdError('新密码至少 6 位'); return; }
    if (newPwd !== confirmPwd) { setPwdError('两次输入的新密码不一致'); return; }
    const email = session?.user?.email;
    if (!email) { setPwdError('登录信息缺失，请重新登录'); return; }
    setPwdSaving(true);
    try {
      // 先校验旧密码是否正确
      const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password: oldPwd });
      if (signInErr) {
        setPwdError(/invalid login credentials|password|incorrect/i.test(signInErr.message)
          ? '旧密码不正确'
          : translateError(signInErr.message));
        return;
      }
      const { error: updErr } = await supabase.auth.updateUser({ password: newPwd });
      if (updErr) {
        setPwdError(translateError(updErr.message));
        return;
      }
      toast.show('密码修改成功', 'success');
      setShowPwd(false);
      setOldPwd(''); setNewPwd(''); setConfirmPwd('');
    } finally {
      setPwdSaving(false);
    }
  };

  const handleUpload = async (asset: ImagePicker.ImagePickerAsset) => {
    if (uploading) return;
    setUploading(true);
    setUploadError('');
    try {
      const { uri, mimeType } = await compressAvatar(asset.uri, asset.mimeType ?? undefined, asset.width ?? undefined);
      const ext = mimeType === 'image/png' ? 'png' : 'jpg';
      const path = `images/${userId}_${Date.now()}.${ext}`;
      const uploadData = await uploadAvatar(uri, path, mimeType);
      const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(uploadData.path);
      await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', userId);
      setLocalAvatarUrl(publicUrl);
      refreshProfile();
      toast.show('头像更新成功', 'success');
    } catch (e: unknown) {
      setUploadError(e instanceof Error ? e.message : '上传失败，请重试');
    } finally {
      setUploading(false);
    }
  };

  const pickFromGallery = async () => {
    setShowPicker(false);
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') { setPermissionDenied(true); return; }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
    if (!res.canceled) void handleUpload(res.assets[0]);
  };

  const pickFromCamera = async () => {
    setShowPicker(false);
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') { setPermissionDenied(true); return; }
    const res = await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [1, 1], quality: 1 });
    if (!res.canceled) void handleUpload(res.assets[0]);
  };

  const handleSignOut = async () => {
    setShowSignOut(false);
    await supabase.auth.signOut();
    router.replace('/');
  };

  const theme = useTheme();
  const visibleSettings = SETTINGS_ACTIONS.filter((s) => s.id !== 'backup' || isAdmin);
  const displayName = ctxProfile?.display_name || ctxProfile?.username || session?.user?.email?.replace('@miaoda.com', '') || '用户';
  const avatarUrl = localAvatarUrl ?? ctxProfile?.avatar_url;

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false}>

        {/* 渐变头部 */}
        <LinearGradient colors={['#0A1A3E', '#0D3080', '#0052CC']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingTop: insets.top + 24, paddingBottom: 44, alignItems: 'center', paddingHorizontal: 20 }}>
          <Pressable onPress={() => setShowPicker(true)} disabled={uploading} style={{ marginBottom: 16 }}>
            <View style={{ padding: 3, borderRadius: 52, backgroundColor: 'rgba(255,255,255,0.5)' }}>
              <View style={{ width: 90, height: 90, borderRadius: 45, overflow: 'hidden', backgroundColor: '#1A3A6E', alignItems: 'center', justifyContent: 'center' }}>
              {avatarUrl ? (
                <Image source={{ uri: avatarUrl }} style={{ width: 90, height: 90 }} contentFit="cover" transition={200} />
                ) : (
                  <User size={44} color="rgba(255,255,255,0.65)" />
                )}
              </View>
            </View>
            <View style={{ position: 'absolute', bottom: 2, right: 2, width: 30, height: 30, borderRadius: 15, backgroundColor: uploading ? '#97A0AF' : '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#0A1A3E' }}>
              {uploading ? <ActivityIndicator size="small" color="#0052CC" /> : <Camera size={14} color="#0052CC" />}
            </View>
          </Pressable>

          <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700', marginBottom: 8, fontFamily: 'Nunito_700Bold' }}>{displayName}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 5 }}>
            <Shield size={13} color={isAdmin ? '#FFD666' : 'rgba(255,255,255,0.7)'} />
            <Text style={{ color: isAdmin ? '#FFD666' : 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: '600' }}>{isAdmin ? '管理员' : '仓管员'}</Text>
          </View>

          {permissionDenied && <Text style={{ color: '#FFAAA5', fontSize: 12, marginTop: 10 }}>请在系统设置中允许访问相机 / 相册</Text>}
          {!!uploadError && <Text style={{ color: '#FFAAA5', fontSize: 12, marginTop: 10 }}>{uploadError}</Text>}
        </LinearGradient>

        {/* 同步状态卡 */}
        <View style={{ marginHorizontal: 16, marginTop: 12 }}>
          <View style={{
            flexDirection: 'row', alignItems: 'center', gap: 10,
            backgroundColor: online ? (syncing ? '#EEF4FF' : '#EFFAF3') : '#FFF7E6',
            borderRadius: 12, padding: 12, borderWidth: 1,
            borderColor: online ? (syncing ? '#B3CDFF' : '#B7E3C4') : '#FFD591',
          }}>
            {online
              ? (syncing
                  ? <ActivityIndicator size="small" color="#0052CC" />
                  : <CheckCircle2 size={15} color="#00875A" />)
              : <WifiOff size={15} color="#FF8B00" />}
            <Text style={{ flex: 1, fontSize: 13, color: online ? (syncing ? '#0052CC' : '#006644') : '#9A6700' }}>
              {online
                ? (syncing
                    ? `正在同步数据${pendingSync > 0 ? `（${pendingSync} 条待同步）` : '…'}`
                    : `已同步${pendingSync > 0 ? ` · ${pendingSync} 条待同步` : ''}${lastSyncAt ? ` · ${formatSyncTime(lastSyncAt)}` : ''}`)
                : `离线模式 · ${pendingSync} 条操作待同步，联网后自动同步`}
            </Text>
          </View>
        </View>

        {/* 管理员功能 */}
        {isAdmin && (
          <View style={{ marginTop: 16 }}>
            <Text style={{ fontSize: 12, color: theme.hint, paddingHorizontal: 16, paddingBottom: 8, fontWeight: '600', letterSpacing: 0.5 }}>管理员功能</Text>
            <View style={{ borderTopWidth: 0.5, borderBottomWidth: 0.5, borderColor: theme.border }}>
              {ADMIN_ACTIONS.map((item, i) => (
                <View key={item.id}>
                  <PressableScale style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card, paddingHorizontal: 16, paddingVertical: 14 }} onPress={() => router.push(item.route as RelativePathString)}>
                    <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: item.color + '18', alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                      <item.Icon size={18} color={item.color} />
                    </View>
                    <Text style={{ flex: 1, fontSize: 16, color: theme.text }}>{item.label}</Text>
                    <ChevronRight size={17} color={theme.hint} />
                  </PressableScale>
                  {i < ADMIN_ACTIONS.length - 1 && <View style={{ height: 0.5, backgroundColor: theme.divider, marginLeft: 66 }} />}
                </View>
              ))}
            </View>
          </View>
        )}

        {/* 设置 */}
        <View style={{ marginTop: 16 }}>
          <Text style={{ fontSize: 12, color: theme.hint, paddingHorizontal: 16, paddingBottom: 8, fontWeight: '600', letterSpacing: 0.5 }}>设置</Text>
          <View style={{ borderTopWidth: 0.5, borderBottomWidth: 0.5, borderColor: theme.border }}>
            {visibleSettings.map((item, i) => (
              <View key={item.id}>
                <PressableScale style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card, paddingHorizontal: 16, paddingVertical: 14 }} onPress={() => router.push(item.route as RelativePathString)}>
                  <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: item.color + '18', alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                    <item.Icon size={18} color={item.color} />
                  </View>
                  <Text style={{ flex: 1, fontSize: 16, color: theme.text, fontFamily: 'Nunito_600SemiBold' }}>{item.label}</Text>
                  <ChevronRight size={17} color={theme.hint} />
                </PressableScale>
                {i < visibleSettings.length - 1 && <View style={{ height: 0.5, backgroundColor: theme.divider, marginLeft: 66 }} />}
              </View>
            ))}
            {/* 修改密码 */}
            <PressableScale style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card, paddingHorizontal: 16, paddingVertical: 14 }} onPress={() => { setPwdError(''); setShowPwd(true); }}>
              <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: '#6554C018', alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                <KeyRound size={18} color="#6554C0" />
              </View>
              <Text style={{ flex: 1, fontSize: 16, color: theme.text, fontFamily: 'Nunito_600SemiBold' }}>修改密码</Text>
              <ChevronRight size={17} color={theme.hint} />
            </PressableScale>
          </View>
        </View>

        {/* 账户 */}
        <View style={{ marginTop: 16, marginBottom: insets.bottom + 24 }}>
          <Text style={{ fontSize: 12, color: theme.hint, paddingHorizontal: 16, paddingBottom: 8, fontWeight: '600', letterSpacing: 0.5 }}>账户</Text>
          <View style={{ borderTopWidth: 0.5, borderBottomWidth: 0.5, borderColor: theme.border }}>
            <PressableScale style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.card, paddingHorizontal: 16, paddingVertical: 14 }} onPress={() => setShowSignOut(true)}>
              <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: '#DE350B18', alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                <LogOut size={18} color="#DE350B" />
              </View>
              <Text style={{ flex: 1, fontSize: 16, color: '#DE350B' }}>退出登录</Text>
            </PressableScale>
          </View>
          <Text style={{ textAlign: 'center', fontSize: 11, color: theme.faint, marginTop: 16 }}>仓管助手 v1.0.0</Text>
        </View>
      </ScrollView>

      {/* 头像选择底部弹窗 */}
      <Modal visible={showPicker} transparent animationType="slide" onRequestClose={() => setShowPicker(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(9,30,66,0.45)' }} onPress={() => setShowPicker(false)}>
          <View style={{ flex: 1 }} />
          <View style={{ backgroundColor: theme.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: insets.bottom + 8 }}>
            <View style={{ alignItems: 'center', paddingVertical: 12 }}>
              <View style={{ width: 40, height: 4, backgroundColor: '#DFE1E6', borderRadius: 2 }} />
            </View>
            <Text style={{ textAlign: 'center', fontSize: 17, fontWeight: '700', color: theme.text, paddingBottom: 16 }}>更换头像</Text>
            <PressableScale style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 15 }} onPress={pickFromGallery}>
              <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: '#DEEBFF', alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                <ImageIcon size={22} color="#0052CC" />
              </View>
              <Text style={{ fontSize: 16, color: theme.text }}>从相册选择</Text>
            </PressableScale>
            <View style={{ height: 0.5, backgroundColor: theme.divider, marginHorizontal: 20 }} />
            <PressableScale style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 15 }} onPress={pickFromCamera}>
              <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: '#E3FCEF', alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                <Camera size={22} color={theme.green} />
              </View>
              <Text style={{ fontSize: 16, color: theme.text }}>拍照</Text>
            </PressableScale>
            <View style={{ height: 8, backgroundColor: theme.bg, marginVertical: 8 }} />
            <PressableScale style={{ alignItems: 'center', paddingVertical: 16 }} onPress={() => setShowPicker(false)}>
              <Text style={{ fontSize: 16, color: theme.hint, fontWeight: '500' }}>取消</Text>
            </PressableScale>
          </View>
        </Pressable>
      </Modal>

      {/* 修改密码弹窗 */}
      <Modal visible={showPwd} transparent animationType="fade" onRequestClose={() => setShowPwd(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(9,30,66,0.45)', justifyContent: 'center', paddingHorizontal: 28 }} onPress={() => setShowPwd(false)}>
          <Pressable style={{ backgroundColor: theme.card, borderRadius: 18, padding: 20 }} onPress={(e) => e.stopPropagation()}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: '#6554C018', alignItems: 'center', justifyContent: 'center' }}>
                <KeyRound size={18} color="#6554C0" />
              </View>
              <Text style={{ fontSize: 17, fontWeight: '700', color: theme.text, fontFamily: 'Nunito_700Bold' }}>修改密码</Text>
            </View>

            <Text style={{ fontSize: 12, color: theme.hint, marginBottom: 6 }}>当前密码</Text>
            <TextInput
              style={{ backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: theme.text, marginBottom: 12 }}
              secureTextEntry value={oldPwd} onChangeText={setOldPwd} placeholder="请输入当前密码" placeholderTextColor={theme.hint} />
            <Text style={{ fontSize: 12, color: theme.hint, marginBottom: 6 }}>新密码（至少 6 位）</Text>
            <TextInput
              style={{ backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: theme.text, marginBottom: 12 }}
              secureTextEntry value={newPwd} onChangeText={setNewPwd} placeholder="请输入新密码" placeholderTextColor={theme.hint} />
            <Text style={{ fontSize: 12, color: theme.hint, marginBottom: 6 }}>确认新密码</Text>
            <TextInput
              style={{ backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: theme.text, marginBottom: 8 }}
              secureTextEntry value={confirmPwd} onChangeText={setConfirmPwd} placeholder="请再次输入新密码" placeholderTextColor={theme.hint} />

            {!!pwdError && (
              <Text style={{ fontSize: 12, color: '#DE350B', marginBottom: 8 }}>{pwdError}</Text>
            )}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <PressableScale style={{ flex: 1, backgroundColor: theme.muted, paddingVertical: 12, borderRadius: 12, alignItems: 'center' }} onPress={() => setShowPwd(false)}>
                <Text style={{ color: theme.sub, fontWeight: '600', fontFamily: 'Nunito_600SemiBold' }}>取消</Text>
              </PressableScale>
              <PressableScale style={{ flex: 1.4, backgroundColor: '#0052CC', paddingVertical: 12, borderRadius: 12, alignItems: 'center' }} onPress={handleChangePassword} disabled={pwdSaving}>
                {pwdSaving
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={{ color: '#fff', fontWeight: '700', fontFamily: 'Nunito_700Bold' }}>确认修改</Text>}
              </PressableScale>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* 退出登录二次确认 */}
      <AlertDialog open={showSignOut} onOpenChange={setShowSignOut}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>退出登录</AlertDialogTitle>
            <AlertDialogDescription>确定要退出当前账号吗？退出后需重新登录才能继续使用。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel><Text>取消</Text></AlertDialogCancel>
            <AlertDialogAction onPress={handleSignOut}><Text>退出登录</Text></AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </View>
  );
}

/** 上次同步时间的简短展示（HH:MM） */
function formatSyncTime(iso: string): string {
  try {
    const d = new Date(iso);
    return `同步于 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}