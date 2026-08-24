import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { View, Text, Pressable } from 'react-native';
import { CheckCircle2, AlertCircle, Info, Undo2 } from 'lucide-react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';

type ToastType = 'success' | 'error' | 'info';

interface ToastAction {
  label: string; // 如「撤回」
  onPress: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  action?: ToastAction;
  duration: number;
}

interface ToastContextValue {
  show: (message: string, type?: ToastType) => void;
  // 带 action 按钮的 toast（如 5 秒内撤回），duration 后自动消失
  showWithAction: (message: string, type: ToastType, action: ToastAction, duration?: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const ICON: Record<ToastType, typeof CheckCircle2> = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
};

const ICON_COLOR: Record<ToastType, string> = {
  success: '#00875A',
  error: '#DE350B',
  info: '#0052CC',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((message: string, type: ToastType = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type, duration: 2200 }]);
    setTimeout(() => dismiss(id), 2200);
  }, [dismiss]);

  const showWithAction = useCallback((message: string, type: ToastType, action: ToastAction, duration = 5000) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type, action, duration }]);
    setTimeout(() => dismiss(id), duration);
  }, [dismiss]);

  return (
    <ToastContext.Provider value={{ show, showWithAction }}>
      {children}
      <View
        style={{
          position: 'absolute',
          top: 64,
          left: 16,
          right: 16,
          gap: 8,
          alignItems: 'center',
          zIndex: 9999,
        }}
      >
        {toasts.map((t) => {
          const Icon = ICON[t.type];
          return (
            <Animated.View
              key={t.id}
              entering={FadeInUp.springify().damping(18)}
              exiting={FadeOutUp.duration(180)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                maxWidth: '100%',
                backgroundColor: '#172B4D',
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 12,
              }}
            >
              <Icon size={18} color={ICON_COLOR[t.type]} />
              <Text style={{ color: '#fff', fontSize: 14, fontWeight: '500', flexShrink: 1 }}>{t.message}</Text>
              {t.action && (
                <Pressable
                  onPress={() => {
                    t.action?.onPress();
                    dismiss(t.id);
                  }}
                  hitSlop={6}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: 'rgba(255,255,255,0.16)',
                    borderRadius: 999,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    marginLeft: 4,
                  }}
                >
                  <Undo2 size={13} color="#FFC069" />
                  <Text style={{ color: '#FFC069', fontSize: 13, fontWeight: '700' }}>{t.action.label}</Text>
                </Pressable>
              )}
            </Animated.View>
          );
        })}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast 必须在 ToastProvider 内使用');
  return ctx;
}
