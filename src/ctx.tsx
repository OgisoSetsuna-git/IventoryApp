import { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { supabase } from '@/client/supabase';
import { resetLocal } from '@/lib/local';
import { initSyncEngine, isNetworkError, scheduleSync } from '@/lib/sync';

export type UserProfile = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  role: string;
};

type SessionContextType = {
  session: Session | null;
  isLoading: boolean;
  profile: UserProfile | null;
  isAdmin: boolean;
  refreshProfile: () => void;
};

const SessionContext = createContext<SessionContextType>({
  session: null,
  isLoading: true,
  profile: null,
  isAdmin: false,
  refreshProfile: () => {},
});

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const appState = useRef(AppState.currentState);

  const fetchProfile = useCallback(async (userId: string) => {
    const { data } = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url, role')
      .eq('id', userId)
      .single();
    if (data) setProfile(data as UserProfile);
  }, []);

  const refreshProfile = useCallback(() => {
    if (session?.user?.id) void fetchProfile(session.user.id);
  }, [session?.user?.id, fetchProfile]);

  useEffect(() => {
    // 同步引擎：网络恢复 / App 回前台时自动冲刷离线队列并拉取云端数据
    initSyncEngine();

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setIsLoading(false);
      if (session?.user?.id) {
        void fetchProfile(session.user.id);
        scheduleSync(100);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_, session) => {
      setSession(session);
      if (session?.user?.id) {
        void fetchProfile(session.user.id);
        // 登录/注册成功：立即同步一次云端数据到本地缓存
        scheduleSync(100);
      } else {
        setProfile(null);
        // 退出登录：清空本地缓存与待同步队列
        void resetLocal();
      }
    });

    // iOS/Android 后台时 JS 线程挂起，autoRefreshToken 定时器停止，回前台需手动续期
    const appStateSubscription = AppState.addEventListener('change', async (nextState) => {
      if (Platform.OS !== 'web' && appState.current.match(/inactive|background/) && nextState === 'active') {
        const { error } = await supabase.auth.refreshSession();
        // 仅当会话真正失效（token 过期/无效）才登出。
        // 断网/网络抖动时刷新失败不代表会话失效，此时登出会触发
        // resetLocal 清空本地缓存与离线同步队列，造成未同步数据丢失。
        if (error && !isNetworkError(error)) {
          await supabase.auth.signOut();
        }
      }
      appState.current = nextState;
    });

    return () => {
      subscription.unsubscribe();
      appStateSubscription.remove();
    };
  }, [fetchProfile]);

  return (
    <SessionContext.Provider value={{ session, isLoading, profile, isAdmin: profile?.role === 'admin', refreshProfile }}>
      {children}
    </SessionContext.Provider>
  );
}

export const useSession = () => useContext(SessionContext);
