import { View, type ViewStyle, type DimensionValue } from 'react-native';

interface Props {
  width?: DimensionValue;
  height?: DimensionValue;
  radius?: number;
  style?: ViewStyle;
}

// 骨架屏占位块
export function Skeleton({ width = '100%', height = 16, radius = 8, style }: Props) {
  return (
    <View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: '#E4E7EC',
        },
        style,
      ]}
    />
  );
}