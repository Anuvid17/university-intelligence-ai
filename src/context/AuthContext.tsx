import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AuthUser, DatabaseStatus } from '../types/api';

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  dbStatus: DatabaseStatus | null;
  refreshDbStatus: () => Promise<DatabaseStatus | null>;
  login: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  register: (fullName: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  // Bearer token kept strictly in React memory (never persisted in localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dbStatus, setDbStatus] = useState<DatabaseStatus | null>(null);

  const apiFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      headers.set('X-Requested-With', 'XMLHttpRequest');
      return fetch(url, {
        ...init,
        headers,
        credentials: 'same-origin',
      });
    },
    [token]
  );

  const refreshDbStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/database/status');
      if (!res.ok) return null;
      const data = (await res.json()) as DatabaseStatus;
      setDbStatus(data);
      return data;
    } catch {
      return null;
    }
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const res = await fetch('/api/auth/me', {
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
        if (res.ok && active) {
          const data = await res.json();
          if (data?.user) {
            setUser(data.user);
          }
        }
      } catch {
        // No active session cookie
      } finally {
        if (active) setLoading(false);
      }
    }
    restoreSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (user) {
      refreshDbStatus();
    } else {
      setDbStatus(null);
    }
  }, [user, refreshDbStatus]);

  const login = async (email: string, password: string, rememberMe: boolean) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'same-origin',
      body: JSON.stringify({ email, password, rememberMe }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || data.detail || 'Sign in failed.');
    }
    setToken(data.token);
    setUser(data.user);
  };

  const register = async (fullName: string, email: string, password: string) => {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'same-origin',
      body: JSON.stringify({ fullName, email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || data.detail || 'Registration failed.');
    }
    setToken(data.token);
    setUser(data.user);
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setToken(null);
      setUser(null);
      setDbStatus(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, token, loading, dbStatus, refreshDbStatus, login, register, logout, apiFetch }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
