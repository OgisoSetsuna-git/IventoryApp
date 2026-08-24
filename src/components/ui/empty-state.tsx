import { View, Text } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { PressableScale } from './pressable-scale';

interface Props {
  icon: LucideIcon;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

// 极简空状态：单色线框图形 + 主操作按钮
export function EmptyState({ icon: Icon, title, description, actionLabel, onAction }: Props) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24 }}>
      <View
        style={{
          width: 72,
          height: 72,
          borderRadius: 36,
          borderWidth: 2,
          borderColor: '#DFE1E6',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 16,
        }}
      >
        <Icon size={32} color="#97A0AF" strokeWidth={1.5} />
      </View>
      <Text style={{ fontSize: 15, fontWeight: '600', color: '#172B4D', textAlign: 'center' }}>
        {title}
      </Text>
      {description ? (
        <Text style={{ fontSize: 13, color: '#6B778C', textAlign: 'center', marginTop: 6, lineHeight: 18 }}>
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <PressableScale
          onPress={onAction}
          style={{
            marginTop: 18,
            backgroundColor: '#0052CC',
            paddingHorizontal: 22,
            paddingVertical: 11,
            borderRadius: 8,
          }}
        >
          <Text style={{ color: '#fff', fontWeight: '600', fontSize: 14 }}>{actionLabel}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}