import { useEffect } from 'react';
import * as Sentry from '@sentry/react-native';
import { Stack } from 'expo-router';
import { ActivityIndicator, View, Text } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { PortalHost } from '@rn-primitives/portal';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts } from 'expo-font';
import { useColorScheme } from 'nativewind';
import {
  Outfit_400Regular,
  Outfit_500Medium,
  Outfit_600SemiBold,
  Outfit_700Bold,
  Outfit_800ExtraBold,
} from '@expo-google-fonts/outfit';

import { SessionProvider, useSession } from '@/ctx';
import { ToastProvider } from '@/components/ui/toast';
import { loadThemeChoice } from '@/lib/theme-storage';
import "../global.css";

// 全局圆润字体基底：数字/英文统一使用 Outfit，中文自动降级至系统圆润字体
// (iOS → 苹方 PingFang SC，Android → 系统 sans-serif)
// 优先级最低，所有页面内显式 fontFamily/fontWeight 均会覆盖此设置
const TextAny = Text as any;
if (!TextAny.defaultProps) TextAny.defaultProps = {};
TextAny.defaultProps.style = [
  { fontFamily: 'Outfit_400Regular', letterSpacing: 0.2 },
  TextAny.defaultProps?.style,
];

Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
});

function RootLayoutNav() {
  const { session, isLoading } = useSession();

  if (isLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4F5F7' }}>
        <ActivityIndicator size="large" color="#0052CC" />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      {/* 公开路由：无需登录即可访问 */}
      <Stack.Protected guard={!session}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* 受保护路由：guard=false 时路由从路由表移除，自动回落至最近可用路由 */}
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  );
}

const RootLayout: React.FC = () => {
  const [fontsLoaded] = useFonts({
    Outfit_400Regular,
    Outfit_500Medium,
    Outfit_600SemiBold,
    Outfit_700Bold,
    Outfit_800ExtraBold,
  });
  const { setColorScheme } = useColorScheme();

  // 启动时恢复用户保存的主题偏好
  useEffect(() => {
    (async () => {
      const choice = await loadThemeChoice();
      setColorScheme(choice);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!fontsLoaded) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4F5F7' }}>
        <ActivityIndicator size="large" color="#0052CC" />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="dark" />
      <SessionProvider>
        <ToastProvider>
          <RootLayoutNav />
          <PortalHost />
        </ToastProvider>
      </SessionProvider>
    </GestureHandlerRootView>
  );
};

export default Sentry.wrap(RootLayout);
