import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, loadStoredSession, setToken, setUnauthorizedHandler } from './api';

export type Shop = {
  id: number; owner_name: string; shop_name: string; phone: string; email?: string; address?: string; upi_id?: string;
  languages: string[]; ui_language: string; receipt_channel: 'whatsapp' | 'sms'; notify_shopkeeper: boolean;
};

type Ctx = {
  ready: boolean;
  shop: Shop | null;
  login: (phone: string, password: string) => Promise<void>;
  register: (data: Record<string, string>) => Promise<void>;
  logout: () => Promise<void>;
  updateShop: (patch: Partial<Shop> & Record<string, any>) => Promise<void>;
};

const AuthCtx = createContext<Ctx>({} as Ctx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [shop, setShop] = useState<Shop | null>(null);

  const logout = useCallback(async () => { await setToken(null); setShop(null); }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => { logout(); });
    (async () => {
      try {
        const { token } = await loadStoredSession();
        if (token) {
          const r = await api<{ shop: Shop }>('/me');
          setShop(r.shop);
        } else if (process.env.EXPO_PUBLIC_REVIEW_DEMO === '1') {
          const r = await api<{ token: string; shop: Shop }>('/auth/demo', { body: {} });
          await setToken(r.token);
          setShop(r.shop);
        }
      } catch {
        // offline or expired – stay on login
      } finally {
        setReady(true);
      }
    })();
  }, [logout]);

  const value = useMemo<Ctx>(() => ({
    ready, shop, logout,
    login: async (phone, password) => {
      const r = await api<{ token: string; shop: Shop }>('/auth/login', { body: { phone, password } });
      await setToken(r.token); setShop(r.shop);
    },
    register: async (data) => {
      const r = await api<{ token: string; shop: Shop }>('/auth/register', { body: data });
      await setToken(r.token); setShop(r.shop);
    },
    updateShop: async (patch) => {
      const r = await api<{ shop: Shop }>('/me', { method: 'PATCH', body: patch });
      setShop(r.shop);
    },
  }), [ready, shop, logout]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
