import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { SystemCapabilities, UserProfile } from '../shared/types';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  capabilities: SystemCapabilities | null;
  unreadNotifications: number;
  refreshUser: () => Promise<void>;
  refreshUnreadCount: () => Promise<void>;
  login: (email: string, password: string) => Promise<UserProfile>;
  signup: (payload: {
    email: string;
    password: string;
    full_name: string;
    role: 'student' | 'staff';
    campus_id?: string;
    department?: string;
  }) => Promise<UserProfile>;
  demoLogin: (email: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const refreshUnreadCount = useCallback(async () => {
    try {
      const { notifications } = await api.getNotifications();
      setUnreadNotifications(notifications.filter((n) => !n.is_read).length);
    } catch {
      setUnreadNotifications(0);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const [meRes, capRes] = await Promise.all([api.getMe(), api.getCapabilities()]);
      setUser(meRes.user);
      setCapabilities(capRes);
      if (meRes.user) {
        await refreshUnreadCount();
      } else {
        setUnreadNotifications(0);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [refreshUnreadCount]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    const res = await api.login({ email, password });
    setUser(res.user);
    await refreshUnreadCount();
    return res.user;
  };

  const signup = async (payload: {
    email: string;
    password: string;
    full_name: string;
    role: 'student' | 'staff';
    campus_id?: string;
    department?: string;
  }) => {
    const res = await api.signup(payload);
    setUser(res.user);
    await refreshUnreadCount();
    return res.user;
  };

  const demoLogin = async (email: string) => {
    const res = await api.demoLogin(email);
    setUser(res.user);
    await refreshUnreadCount();
    return res.user;
  };

  const logout = async () => {
    await api.logout();
    setUser(null);
    setUnreadNotifications(0);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        capabilities,
        unreadNotifications,
        refreshUser,
        refreshUnreadCount,
        login,
        signup,
        demoLogin,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
