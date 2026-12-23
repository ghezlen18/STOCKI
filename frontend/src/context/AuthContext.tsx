"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, getStoredToken, setStoredToken } from "@/lib/api";
import { AuthUser, OCRDocType } from "@/lib/types";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => void;
  hasPermission: (perm: string) => boolean;
  allowedDocTypes: () => OCRDocType[];
  getHomeRoute: (u?: AuthUser | null) => string;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function checkPermission(user: AuthUser | null, perm: string): boolean {
  if (!user?.role?.permissions) return false;
  const perms = user.role.permissions;
  if (perms["*"] === true) return true;
  if (perms[perm] === true) return true;
  if (
    perms["view_all"] === true &&
    perm !== "rules_manage" &&
    perm !== "schema_manage" &&
    perm !== "users_manage"
  ) {
    return true;
  }
  return false;
}

function computeHomeRoute(user: AuthUser | null): string {
  if (!user) return "/login";
  if (checkPermission(user, "dashboard")) return "/dashboard";
  if (checkPermission(user, "procurement")) return "/procurement";
  if (checkPermission(user, "inventory")) return "/inventory";
  if (checkPermission(user, "finance")) return "/finance";
  if (checkPermission(user, "ocr_review")) return "/ocr-review";
  return "/login";
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .getMe()
      .then((u) => setUser(u))
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    setStoredToken(res.access_token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
  }, []);

  const hasPermission = useCallback(
    (perm: string) => checkPermission(user, perm),
    [user]
  );

  const allowedDocTypes = useCallback((): OCRDocType[] => {
    if (!user?.role?.permissions) return [];
    const perms = user.role.permissions;
    if (perms["*"] === true || perms["view_all"] === true) {
      return ["PURCHASE_ORDER", "DELIVERY_NOTE", "COA", "INVOICE", "CUSTOMS"];
    }
    const list = perms["ocr_doc_types"];
    return Array.isArray(list) ? (list as OCRDocType[]) : [];
  }, [user]);

  const getHomeRoute = useCallback(
    (u?: AuthUser | null) => computeHomeRoute(u !== undefined ? u : user),
    [user]
  );

  return (
    <AuthContext.Provider
      value={{ user, loading, login, logout, hasPermission, allowedDocTypes, getHomeRoute }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
