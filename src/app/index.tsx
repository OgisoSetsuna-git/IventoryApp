import { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';

// 直接跳转登录页，不需要引导页
export default function IndexPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/(auth)/sign-in' as never);
  }, []);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0A2472' }}>
      <ActivityIndicator color="#fff" size="large" />
    </View>
  );
}
