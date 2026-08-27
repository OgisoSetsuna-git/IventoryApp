import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * 当前键盘高度（收起时为 0）。
 * 用于给吸底按钮栏 / 输入区让位，解决 Android 全面屏（edge-to-edge）下
 * 键盘弹出遮挡按钮和输入框的问题。
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvt, (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(hideEvt, () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}
