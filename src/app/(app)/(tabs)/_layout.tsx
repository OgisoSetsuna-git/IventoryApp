import { Tabs, useFocusEffect } from 'expo-router';
import { FileText, Home, Package, User } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getDashboardStats } from '@/lib/database';
import { useTheme } from '@/lib/use-theme';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const [badge, setBadge] = useState<number | undefined>(undefined);

  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      const s = await getDashboardStats();
      if (active) setBadge(s.warningCount + s.zeroStockCount > 0 ? s.warningCount + s.zeroStockCount : undefined);
    })();
    return () => {
      active = false;
    };
  }, []));

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.hint,
        tabBarStyle: {
          height: 58 + insets.bottom,
          paddingBottom: insets.bottom,
          paddingTop: 8,
          backgroundColor: theme.card,
          borderTopColor: theme.border,
          borderTopWidth: 0.5,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        headerShown: false,
      }}
      initialRouteName="home"
    >
      <Tabs.Screen
        name="home"
        options={{
          title: '首页',
          tabBarIcon: ({ color, size, focused }) => (
            <Home size={size} color={color} fill={focused ? color : 'transparent'} />
          ),
        }}
      />
      <Tabs.Screen
        name="products"
        options={{
          title: '商品',
          tabBarBadge: badge,
          tabBarBadgeStyle: { backgroundColor: '#DE350B', color: '#fff' },
          tabBarIcon: ({ color, size, focused }) => (
            <Package size={size} color={color} fill={focused ? color : 'transparent'} />
          ),
        }}
      />
      <Tabs.Screen
        name="logs"
        options={{
          title: '日志',
          tabBarIcon: ({ color, size, focused }) => (
            <FileText size={size} color={color} fill={focused ? color : 'transparent'} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: '我的',
          tabBarIcon: ({ color, size, focused }) => (
            <User size={size} color={color} fill={focused ? color : 'transparent'} />
          ),
        }}
      />
    </Tabs>
  );
}
