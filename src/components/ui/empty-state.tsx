import type { LucideIcon } from 'lucide-react-native';
import { Text, View } from 'react-native';
import { PressableScale } from './pressable-scale';
import { useTheme } from '@/lib/use-theme';

interface Props {
  icon: LucideIcon;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

// 极简空状态：单色线框图形 + 主操作按钮（主题色适配浅色/黑暗模式）
export function EmptyState({ icon: Icon, title, description, actionLabel, onAction }: Props) {
  const theme = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24 }}>
      <View
        style={{
          width: 72,
          height: 72,
          borderRadius: 36,
          borderWidth: 2,
          borderColor: theme.border,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 16,
        }}
      >
        <Icon size={32} color={theme.hint} strokeWidth={1.5} />
      </View>
      <Text style={{ fontSize: 15, fontWeight: '600', color: theme.text, textAlign: 'center' }}>
        {title}
      </Text>
      {description ? (
        <Text style={{ fontSize: 13, color: theme.sub, textAlign: 'center', marginTop: 6, lineHeight: 18 }}>
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <PressableScale
          onPress={onAction}
          style={{
            marginTop: 18,
            backgroundColor: theme.primary,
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
