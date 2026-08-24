import { useRef, useState } from 'react';
import { View, Text, Pressable, TextInput } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/lib/use-theme';

interface StepperInputProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
  onMaxReached?: () => void;
  quickSteps?: number[];
}

const MONO = process.env.EXPO_OS === 'ios' ? 'Menlo' : 'monospace';

export default function StepperInput({
  value,
  min = 1,
  max,
  onChange,
  onMaxReached,
  quickSteps = [10, 50, 100],
}: StepperInputProps) {
  const theme = useTheme();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));

  const canDecrease = value > min;
  const canIncrease = max === undefined || value < max;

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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Pressable
          style={{
            width: 48,
            height: 48,
            borderRadius: 12,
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
          <Minus size={20} color={canDecrease ? theme.primary : theme.hint} />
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
              width: 90,
              textAlign: 'center',
              fontSize: 30,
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
                fontSize: 30,
                fontWeight: '800',
                color: theme.text,
                width: 90,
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
            width: 48,
            height: 48,
            borderRadius: 12,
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
          <Plus size={20} color={canIncrease ? theme.primary : theme.hint} />
        </Pressable>
      </View>

      {/* 快捷按钮 */}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
        {quickSteps.map((s) => {
          const disabled = max !== undefined && value + s > max;
          return (
            <Pressable
              key={s}
              disabled={disabled}
              onPress={() => step(s)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 7,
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
    </View>
  );
}
