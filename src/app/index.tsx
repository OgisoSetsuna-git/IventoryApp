import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';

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
