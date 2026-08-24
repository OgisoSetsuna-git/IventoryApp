import { Stack } from 'expo-router';

export default function AppLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="inbound" options={{ presentation: 'formSheet' }} />
      <Stack.Screen name="outbound" options={{ presentation: 'formSheet' }} />
      <Stack.Screen name="inventory-new" options={{ presentation: 'formSheet' }} />
      <Stack.Screen name="inventory-check" />
      <Stack.Screen name="product-new" options={{ presentation: 'formSheet' }} />
      <Stack.Screen name="product-edit" />
      <Stack.Screen name="categories" />
      <Stack.Screen name="batch-import" />
      <Stack.Screen name="deleted-products" />
      <Stack.Screen name="replenishment" />
      <Stack.Screen name="purchase-list" />
    </Stack>
  );
}
