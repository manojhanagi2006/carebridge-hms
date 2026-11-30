import React, { createContext, useContext, useEffect, useState } from "react";
import {
  apiRequest,
  clearStoredSession,
  getStoredToken,
  getStoredUser,
  setStoredSession,
} from "../api/client";
import type { RoleType, User } from "../types";

interface LoginResponse {
  access_token: string;
  user: User;
  patient_health_id?: string | null;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string, expectedRole?: RoleType) => Promise<User>;
  setSessionFromAuthResponse: (res: LoginResponse) => User;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(() => getStoredUser<User>());
  const [loading, setLoading] = useState<boolean>(true);

  const refreshUser = async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiRequest<User>("/api/auth/me");
      setUser(me);
      setStoredSession(token, me);
    } catch {
      clearStoredSession();
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshUser();
  }, []);

  const setSessionFromAuthResponse = (res: LoginResponse): User => {
    setStoredSession(res.access_token, res.user);
    setUser(res.user);
    return res.user;
  };

  const login = async (email: string, password: string, expectedRole?: RoleType): Promise<User> => {
    const res = await apiRequest<LoginResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, expected_role: expectedRole }),
    });
    return setSessionFromAuthResponse(res);
  };

  const logout = () => {
    clearStoredSession();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, setSessionFromAuthResponse, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
