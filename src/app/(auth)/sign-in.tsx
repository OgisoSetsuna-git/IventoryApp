/**
 * 登录 / 注册页
 * 旭丽五交化库存通 — 高大上企业风格
 * - 记住用户名（原生端密码一并存入 SecureStore 系统加密存储；
 *   Web 端仅记住用户名，密码不落盘，防明文泄露）
 * - 忘记密码（联系管理员提示）
 * - 无用户协议勾选
 */

import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { Check, Eye, EyeOff, HelpCircle, Warehouse } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated,
  KeyboardAvoidingView, Pressable,ScrollView,Text, TextInput, 
  View, 
} from 'react-native';
import { supabase } from '@/client/supabase';
import { translateError } from '@/lib/errors';

type AuthMode = 'login' | 'register';

const SAVED_USER_KEY = 'xuli_saved_username';
const SAVED_PASS_KEY = 'xuli_saved_password';

type SavedCreds = { username: string; password: string } | null;

async function loadSaved(): Promise<SavedCreds> {
  if (process.env.EXPO_OS === 'web') {
    // Web 端历史版本曾把明文密码写入 localStorage，这里读取时顺带清除
    localStorage.removeItem(SAVED_PASS_KEY);
    const u = localStorage.getItem(SAVED_USER_KEY);
    return u ? { username: u, password: '' } : null;
  }
  const [u, p] = await Promise.all([
    SecureStore.getItemAsync(SAVED_USER_KEY),
    SecureStore.getItemAsync(SAVED_PASS_KEY),
  ]);
  return u && p ? { username: u, password: p } : null;
}
async function saveSaved(username: string, password: string) {
  if (process.env.EXPO_OS === 'web') {
    // Web 端只记住用户名，密码每次手动输入（localStorage 明文可被 XSS/共用电脑窃取）
    localStorage.setItem(SAVED_USER_KEY, username);
    localStorage.removeItem(SAVED_PASS_KEY);
  } else {
    // 原生端使用系统 Keychain/Keystore 加密存储
    await Promise.all([
      SecureStore.setItemAsync(SAVED_USER_KEY, username),
      SecureStore.setItemAsync(SAVED_PASS_KEY, password),
    ]);
  }
}
async function clearSaved() {
  if (process.env.EXPO_OS === 'web') {
    localStorage.removeItem(SAVED_USER_KEY);
    localStorage.removeItem(SAVED_PASS_KEY);
  } else {
    await Promise.all([
      SecureStore.deleteItemAsync(SAVED_USER_KEY),
      SecureStore.deleteItemAsync(SAVED_PASS_KEY),
    ]);
  }
}

export default function SignInScreen() {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // 加载保存的用户名 + 密码
  useEffect(() => {
    (async () => {
      const saved = await loadSaved();
      if (saved) { setUsername(saved.username); setPassword(saved.password); setRememberMe(true); }
    })();
  }, []);

  // logo 淡入动画
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(30)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 600, useNativeDriver: true }),
    ]).start();
  }, []);

  const validate = (): string => {
    if (!username.trim()) return '请输入用户名';
    if (!/^[a-zA-Z0-9_]+$/.test(username.trim())) return '用户名只能包含字母、数字和下划线';
    if (!password) return '请输入密码';
    if (password.length < 6) return '密码至少 6 位';
    return '';
  };

  const handleAuth = async () => {
    const err = validate();
    if (err) { setError(err); return; }
    setLoading(true);
    setError('');
    const email = `${username.trim().toLowerCase()}@miaoda.com`;
    if (mode === 'login') {
      const { error: e } = await supabase.auth.signInWithPassword({ email, password });
      if (e) {
        setError(translateError(e.message));
        setLoading(false);
        return;
      }
      if (rememberMe) await saveSaved(username.trim().toLowerCase(), password);
      else await clearSaved();
      router.replace('/');
    } else {
      const { error: e } = await supabase.auth.signUp({ email, password });
      if (e) {
        setError(translateError(e.message));
        setLoading(false);
        return;
      }
      router.replace('/');
    }
    setLoading(false);
  };

  return (
    <KeyboardAvoidingView
      behavior={process.env.EXPO_OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1 }}
    >
      {/* 渐变背景 */}
      <LinearGradient
        colors={['#0A1F6B', '#0D47A1', '#1565C0']}
        locations={[0, 0.5, 1]}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── 品牌区 ── */}
          <Animated.View style={{
            opacity: fadeAnim,
            transform: [{ translateY: slideAnim }],
            alignItems: 'center',
            paddingTop: 72,
            paddingBottom: 36,
            paddingHorizontal: 32,
          }}>
            {/* 图标 */}
            <View style={{
              width: 88, height: 88, borderRadius: 26,
              backgroundColor: 'rgba(255,255,255,0.15)',
              borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)',
              alignItems: 'center', justifyContent: 'center', marginBottom: 18,
              shadowColor: '#000', shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.4, shadowRadius: 20,
            }}>
              <Warehouse size={44} color="#fff" />
            </View>

            {/* 公司名 */}
            <Text style={{
              color: 'rgba(255,255,255,0.65)', fontSize: 14, letterSpacing: 3,
              fontFamily: 'Nunito_600SemiBold', marginBottom: 4,
            }}>
              旭丽五交化
            </Text>
            <Text style={{
              color: '#fff', fontSize: 32, fontWeight: '800',
              fontFamily: 'Nunito_800ExtraBold', letterSpacing: 1,
            }}>
              库存通
            </Text>
            <Text style={{
              color: 'rgba(255,255,255,0.5)', fontSize: 13,
              fontFamily: 'Nunito_400Regular', marginTop: 6,
            }}>
              智慧仓储 · 精准管理
            </Text>
          </Animated.View>

          {/* ── 表单卡片 ── */}
          <View style={{
            flex: 1,
            backgroundColor: '#fff',
            borderTopLeftRadius: 36, borderTopRightRadius: 36,
            paddingHorizontal: 28, paddingTop: 32, paddingBottom: 48,
            shadowColor: '#000', shadowOffset: { width: 0, height: -4 },
            shadowOpacity: 0.12, shadowRadius: 24,
          }}>
            {/* 模式切换 */}
            <View style={{
              flexDirection: 'row', backgroundColor: '#F0F4FF',
              borderRadius: 14, padding: 4, marginBottom: 28,
            }}>
              {(['login', 'register'] as AuthMode[]).map((m) => (
                <Pressable
                  key={m}
                  style={{
                    flex: 1, paddingVertical: 11, borderRadius: 10,
                    alignItems: 'center',
                    backgroundColor: mode === m ? '#0052CC' : 'transparent',
                    shadowColor: mode === m ? '#0052CC' : 'transparent',
                    shadowOffset: { width: 0, height: 3 },
                    shadowOpacity: mode === m ? 0.35 : 0,
                    shadowRadius: 8,
                  }}
                  onPress={() => { setMode(m); setError(''); setShowForgot(false); }}
                >
                  <Text style={{
                    fontFamily: 'Nunito_700Bold', fontSize: 15,
                    color: mode === m ? '#fff' : '#6B778C',
                  }}>
                    {m === 'login' ? '登录' : '注册'}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* 用户名 */}
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#344563', marginBottom: 8, fontFamily: 'Nunito_600SemiBold' }}>
              用户名
            </Text>
            <View style={{
              flexDirection: 'row', alignItems: 'center',
              backgroundColor: '#F7F9FC', borderRadius: 14,
              borderWidth: 1.5, borderColor: '#DFE6F0',
              paddingHorizontal: 16, marginBottom: 18,
            }}>
              <TextInput
                style={{ flex: 1, paddingVertical: 14, fontSize: 15, color: '#172B4D', fontFamily: 'Nunito_400Regular' }}
                placeholder="仅限字母、数字、下划线"
                placeholderTextColor="#A8B4C8"
                value={username}
                onChangeText={(v) => { setUsername(v); setError(''); }}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
              />
            </View>

            {/* 密码 */}
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#344563', marginBottom: 8, fontFamily: 'Nunito_600SemiBold' }}>
              密码
            </Text>
            <View style={{
              flexDirection: 'row', alignItems: 'center',
              backgroundColor: '#F7F9FC', borderRadius: 14,
              borderWidth: 1.5, borderColor: '#DFE6F0',
              paddingHorizontal: 16, marginBottom: 16,
            }}>
              <TextInput
                style={{ flex: 1, paddingVertical: 14, fontSize: 15, color: '#172B4D', fontFamily: 'Nunito_400Regular' }}
                placeholder="请输入密码（至少 6 位）"
                placeholderTextColor="#A8B4C8"
                value={password}
                onChangeText={(v) => { setPassword(v); setError(''); }}
                secureTextEntry={!showPass}
                returnKeyType="done"
                onSubmitEditing={handleAuth}
              />
              <Pressable onPress={() => setShowPass(!showPass)} style={{ padding: 4 }}>
                {showPass
                  ? <EyeOff size={20} color="#8B9DC0" />
                  : <Eye size={20} color="#8B9DC0" />}
              </Pressable>
            </View>

            {/* 记住密码 + 忘记密码（仅登录模式） */}
            {mode === 'login' && (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <Pressable
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                  onPress={() => setRememberMe(!rememberMe)}
                >
                  <View style={{
                    width: 20, height: 20, borderRadius: 6, borderWidth: 1.5,
                    borderColor: rememberMe ? '#0052CC' : '#C5D1E5',
                    backgroundColor: rememberMe ? '#0052CC' : '#fff',
                    alignItems: 'center', justifyContent: 'center',
                  }}>
                    {rememberMe && <Check size={13} color="#fff" strokeWidth={3} />}
                  </View>
                  <Text style={{ fontSize: 13, color: '#6B778C', fontFamily: 'Nunito_400Regular' }}>记住用户名</Text>
                </Pressable>
                <Pressable
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                  onPress={() => { setShowForgot(!showForgot); setError(''); }}
                >
                  <HelpCircle size={14} color="#0052CC" />
                  <Text style={{ fontSize: 13, color: '#0052CC', fontFamily: 'Nunito_600SemiBold' }}>忘记密码</Text>
                </Pressable>
              </View>
            )}

            {/* 忘记密码提示 */}
            {showForgot && (
              <View style={{
                backgroundColor: '#EEF4FF', borderRadius: 12, padding: 14,
                marginBottom: 12, borderLeftWidth: 3, borderLeftColor: '#0052CC',
              }}>
                <Text style={{ fontSize: 13, color: '#0052CC', lineHeight: 20, fontFamily: 'Nunito_400Regular' }}>
                  请联系系统管理员重置您的密码。{'\n'}
                  管理员可在「用户管理」中更新账号信息。
                </Text>
              </View>
            )}

            {/* 错误提示 */}
            {!!error && (
              <View style={{
                backgroundColor: '#FFF0EE', borderRadius: 10, padding: 12,
                marginBottom: 12, borderLeftWidth: 3, borderLeftColor: '#DE350B',
              }}>
                <Text style={{ fontSize: 13, color: '#DE350B', fontFamily: 'Nunito_400Regular' }}>{error}</Text>
              </View>
            )}

            {/* 提交按钮 */}
            <Pressable
              onPress={handleAuth}
              disabled={loading}
              style={{ marginTop: 8, borderRadius: 16, overflow: 'hidden' }}
            >
              <LinearGradient
                colors={loading ? ['#7FB2F0', '#7FB2F0'] : ['#0052CC', '#1565C0', '#0D47A1']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={{
                  paddingVertical: 16, alignItems: 'center', justifyContent: 'center',
                  shadowColor: '#0052CC', shadowOffset: { width: 0, height: 6 },
                  shadowOpacity: 0.4, shadowRadius: 16,
                }}
              >
                {loading
                  ? <ActivityIndicator color="#fff" size="small" />
                  : <Text style={{ color: '#fff', fontFamily: 'Nunito_700Bold', fontSize: 17, letterSpacing: 0.5 }}>
                      {mode === 'login' ? '登  录' : '创建账号'}
                    </Text>}
              </LinearGradient>
            </Pressable>

            {/* 底部版权 */}
            <Text style={{
              textAlign: 'center', fontSize: 11, color: '#C4CFDE',
              marginTop: 28, fontFamily: 'Nunito_400Regular',
            }}>
              旭丽五交化 · 仅限授权人员使用
            </Text>
          </View>
        </ScrollView>
      </LinearGradient>
    </KeyboardAvoidingView>
  );
}
