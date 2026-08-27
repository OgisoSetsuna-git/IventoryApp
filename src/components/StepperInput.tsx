import * as Haptics from 'expo-haptics';
import { Minus, Plus } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useTheme } from '@/lib/use-theme';

interface StepperInputProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
  onMaxReached?: () => void;
  quickSteps?: number[];
  /** 紧凑模式：缩小按钮与数字，用于入库/出库表单节流空间 */
  compact?: boolean;
}

const MONO = 'Nunito_700Bold';

export default function StepperInput({
  value,
  min = 1,
  max,
  onChange,
  onMaxReached,
  quickSteps = [10, 50, 100],
  compact = false,
}: StepperInputProps) {
  const theme = useTheme();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));

  const canDecrease = value > min;
  const canIncrease = max === undefined || value < max;

  const btnSize = compact ? 40 : 48;
  const numFont = compact ? 24 : 30;
  const numWidth = compact ? 72 : 90;
  const gap = compact ? 10 : 16;

  const step = (delta: number) => {
    const next = value + delta;
    if (next < min || (max !== undefined && next > max)) {
      if (delta > 0 && onMaxReached) onMaxReached();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    onChange(next);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const startLongPress = (delta: number) => {
    timeoutRef.current = setTimeout(() => {
      intervalRef.current = setInterval(() => step(delta), 80);
    }, 300);
  };

  const stopLongPress = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (intervalRef.current) clearInterval(intervalRef.current);
  };

  const commitDraft = () => {
    const n = parseInt(draft, 10);
    if (Number.isNaN(n)) {
      onChange(min);
    } else {
      let v = n;
      if (v < min) v = min;
      if (max !== undefined && v > max) {
        v = max;
        if (onMaxReached) onMaxReached();
      }
      onChange(v);
    }
    setEditing(false);
  };

  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap }}>
        <Pressable
          style={{
            width: btnSize,
            height: btnSize,
            borderRadius: compact ? 10 : 12,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1.5,
            borderColor: canDecrease ? theme.primary : theme.border,
            backgroundColor: canDecrease ? theme.card : theme.muted,
          }}
          onPress={() => step(-1)}
          onLongPress={() => startLongPress(-1)}
          onPressOut={stopLongPress}
          disabled={!canDecrease}
          accessibilityLabel="减少数量"
        >
          <Minus size={compact ? 18 : 20} color={canDecrease ? theme.primary : theme.hint} />
        </Pressable>

        {editing ? (
          <TextInput
            autoFocus
            keyboardType="number-pad"
            value={draft}
            onChangeText={setDraft}
            onBlur={commitDraft}
            onSubmitEditing={commitDraft}
            style={{
              width: numWidth,
              textAlign: 'center',
              fontSize: numFont,
              fontWeight: '800',
              color: theme.text,
              fontFamily: MONO,
              borderBottomWidth: 2,
              borderBottomColor: theme.primary,
            }}
          />
        ) : (
          <Pressable onPress={() => { setDraft(String(value)); setEditing(true); }} hitSlop={8}>
            <Text
              style={{
                fontSize: numFont,
                fontWeight: '800',
                color: theme.text,
                width: numWidth,
                textAlign: 'center',
                fontFamily: MONO,
                fontVariant: ['tabular-nums'],
              }}
            >
              {value}
            </Text>
          </Pressable>
        )}

        <Pressable
          style={{
            width: btnSize,
            height: btnSize,
            borderRadius: compact ? 10 : 12,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1.5,
            borderColor: canIncrease ? theme.primary : theme.border,
            backgroundColor: canIncrease ? theme.card : theme.muted,
          }}
          onPress={() => step(1)}
          onLongPress={() => startLongPress(1)}
          onPressOut={stopLongPress}
          disabled={!canIncrease}
          accessibilityLabel="增加数量"
        >
          <Plus size={compact ? 18 : 20} color={canIncrease ? theme.primary : theme.hint} />
        </Pressable>
      </View>

      {/* 快捷按钮 */}
      {quickSteps.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: compact ? 10 : 16 }}>
          {quickSteps.map((s) => {
            const disabled = max !== undefined && value + s > max;
            return (
              <Pressable
                key={s}
                disabled={disabled}
                onPress={() => step(s)}
                style={{
                  paddingHorizontal: compact ? 11 : 14,
                  paddingVertical: compact ? 6 : 7,
                  borderRadius: 10,
                  backgroundColor: disabled ? theme.muted : theme.primaryBg,
                  borderWidth: 1,
                  borderColor: disabled ? theme.border : theme.primary,
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: disabled ? theme.hint : theme.primary, fontFamily: MONO }}>+{s}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
