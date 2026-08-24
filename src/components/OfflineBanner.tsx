import { View, Text } from 'react-native';
import { WifiOff } from 'lucide-react-native';

interface OfflineBannerProps {
  pendingCount?: number;
}

export default function OfflineBanner({ pendingCount = 0 }: OfflineBannerProps) {
  return (
    <View
      className="flex-row items-center gap-2 px-4 py-2.5"
      style={{ backgroundColor: '#FFAB00' }}
      accessibilityLabel={`离线模式，待同步${pendingCount}条`}
      accessibilityLiveRegion="polite"
    >
      <WifiOff size={14} color="#fff" />
      <Text className="text-white text-xs font-semibold flex-1">
        📡 离线模式 · 待同步 {pendingCount} 条
      </Text>
    </View>
  );
}
