import { useCallback, useState } from 'react';
import {
  View, Text, Pressable, ScrollView, Modal, ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import type { RelativePathString } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { fetch } from 'expo/fetch';
import {
  Camera, ImageIcon, LogOut, Tag, Package, Trash2, Users,
  ChevronRight, Shield, User, WifiOff, Bell, Moon, Database, HelpCircle, Info,
} from 'lucide-react-native';
import { supabase } from '@/client/supabase';
import { useSession } from '@/ctx';
import { getDashboardStats, getSyncQueueCount } from '@/lib/database';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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

  const [pendingSync, setPendingSync] = useState(0);
  // 头像乐观更新：上传成功后立即显示新 URL，context 异步刷新
  const [localAvatarUrl, setLocalAvatarUrl] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [showSignOut, setShowSignOut] = useState(false);

  // profile 直接来自 SessionContext（已在登录时加载），个人中心聚焦账号与设置，不再展示库存统计
  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      const pending = await getSyncQueueCount();
      if (!active) return;
      setPendingSync(pending);
    })();
    return () => { active = false; };
  }, []));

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

          <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700', marginBottom: 8, fontFamily: 'Outfit_700Bold' }}>{displayName}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 5 }}>
            <Shield size={13} color={isAdmin ? '#FFD666' : 'rgba(255,255,255,0.7)'} />
            <Text style={{ color: isAdmin ? '#FFD666' : 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: '600' }}>{isAdmin ? '管理员' : '仓管员'}</Text>
          </View>

          {permissionDenied && <Text style={{ color: '#FFAAA5', fontSize: 12, marginTop: 10 }}>请在系统设置中允许访问相机 / 相册</Text>}
          {!!uploadError && <Text style={{ color: '#FFAAA5', fontSize: 12, marginTop: 10 }}>{uploadError}</Text>}
        </LinearGradient>

        {/* 离线提示 */}
        {pendingSync > 0 && (
          <View style={{ marginHorizontal: 16, marginTop: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFF7E6', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#FFD591' }}>
              <WifiOff size={15} color="#FF8B00" />
              <Text style={{ flex: 1, fontSize: 13, color: '#9A6700' }}>离线模式 · {pendingSync} 条操作待同步</Text>
            </View>
          </View>
        )}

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
                  <Text style={{ flex: 1, fontSize: 16, color: theme.text, fontFamily: 'Outfit_600SemiBold' }}>{item.label}</Text>
                  <ChevronRight size={17} color={theme.hint} />
                </PressableScale>
                {i < visibleSettings.length - 1 && <View style={{ height: 0.5, backgroundColor: theme.divider, marginLeft: 66 }} />}
              </View>
            ))}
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