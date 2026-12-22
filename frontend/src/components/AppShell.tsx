"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Camera,
  ClipboardCheck,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  Layers,
  LogOut,
  Package,
  Receipt,
  ShieldAlert,
  Sliders,
  Users,
  WifiOff,
} from "lucide-react";
import { api } from "@/lib/api";
import { NavBadgeCounts } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import { Badge, Button, Card, CardContent } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", shortLabel: "Home", icon: LayoutDashboard, perm: "dashboard" },
  { href: "/dock-upload", label: "Scan & Upload", shortLabel: "Scan", icon: Camera, perm: "dock_upload" },
  { href: "/ocr-review", label: "OCR HITL Review", shortLabel: "Review", icon: ClipboardCheck, perm: "ocr_review" },
  { href: "/inventory", label: "FEFO Inventory", shortLabel: "Stock", icon: Package, perm: "inventory" },
  { href: "/procurement", label: "Purchase Orders", shortLabel: "POs", icon: FileSpreadsheet, perm: "procurement" },
  { href: "/finance", label: "Finance & AP", shortLabel: "Finance", icon: Receipt, perm: "finance" },
  { href: "/audit", label: "Audit Trail", shortLabel: "Audit", icon: History, perm: "audit_view" },
  { href: "/rules", label: "Rules Engine", shortLabel: "Rules", icon: Sliders, perm: "rules_manage" },
  { href: "/users", label: "Users & Roles", shortLabel: "Users", icon: Users, perm: "users_manage" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout, hasPermission, getHomeRoute } = useAuth();
  const [badges, setBadges] = useState<NavBadgeCounts>({
    ocr_needs_review: 0,
    blocked_batches: 0,
    low_stock_items: 0,
    invoices_pending: 0,
  });
  const [offline, setOffline] = useState(false);

  const isLoginPage = pathname === "/login";

  // Register PWA Service Worker & track online/offline status
  useEffect(() => {
    if (typeof window === "undefined") return;
    setOffline(!navigator.onLine);
    const goOnline = () => setOffline(false);
    const goOffline = () => setOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // Poll real-time department-scoped sidebar notification badges
  useEffect(() => {
    if (!user || isLoginPage) return;
    let active = true;
    const fetchBadges = () => {
      api
        .getNavBadges()
        .then((b) => {
          if (active) setBadges(b);
        })
        .catch(() => {});
    };
    fetchBadges();
    const timer = setInterval(fetchBadges, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user, isLoginPage, pathname]);

  useEffect(() => {
    if (!loading && !user && !isLoginPage) {
      router.replace("/login");
    }
  }, [loading, user, isLoginPage, router]);

  if (isLoginPage) {
    return <>{children}</>;
  }

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Verifying department credentials...
      </div>
    );
  }

  const allowedNav = NAV_ITEMS.filter((item) => hasPermission(item.perm));
  const currentRouteMeta = NAV_ITEMS.find(
    (item) => pathname === item.href || pathname.startsWith(item.href + "/")
  );
  const routeAuthorized = !currentRouteMeta || hasPermission(currentRouteMeta.perm);

  const handleLogout = () => {
    logout();
    router.push("/login");
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white z-30">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-200">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <div className="font-bold text-slate-900 text-sm leading-tight">Holistic ERP</div>
            <div className="text-[11px] font-medium text-slate-500">Department RBAC Active</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {allowedNav.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            const badgeCount =
              item.href === "/ocr-review"
                ? badges.ocr_needs_review
                : item.href === "/inventory"
                ? badges.blocked_batches + badges.low_stock_items
                : item.href === "/finance"
                ? badges.invoices_pending
                : 0;
            const badgeDanger = item.href === "/inventory" && badges.blocked_batches > 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-blue-50 text-blue-700 border border-blue-100"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className={cn("h-4 w-4 shrink-0", active ? "text-blue-600" : "text-slate-400")} />
                  <span className="truncate">{item.label}</span>
                </span>
                {badgeCount > 0 && (
                  <span
                    className={cn(
                      "inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold",
                      badgeDanger
                        ? "bg-rose-600 text-white"
                        : "bg-amber-100 text-amber-800 border border-amber-300"
                    )}
                  >
                    {badgeCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {offline && (
          <div className="mx-3 mb-2 rounded-lg bg-amber-50 border border-amber-300 px-3 py-2 text-[11px] font-semibold text-amber-900 flex items-center gap-2">
            <WifiOff className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            Offline PWA Mode — Scans will queue
          </div>
        )}

        {/* Signed-in Department Identity & Switcher */}
        <div className="p-4 border-t border-slate-200 space-y-2.5">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-bold text-slate-900 truncate">{user.full_name}</div>
            <div className="text-[11px] text-slate-500 truncate">{user.department}</div>
            <div className="mt-1.5">
              <Badge variant={user.role?.name === "ADMIN" || user.role?.name === "DEPARTMENT_HEAD" ? "info" : "neutral"}>
                {user.role?.name || "USER"}
              </Badge>
            </div>
          </div>
          <Button variant="outline" size="sm" className="w-full" onClick={handleLogout}>
            <LogOut className="h-3.5 w-3.5" /> Switch Department / Sign Out
          </Button>
        </div>
      </aside>

      {/* Mobile / Tablet Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 backdrop-blur px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shrink-0">
            <Layers className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-slate-900 text-sm leading-none truncate">
              {user.full_name}
            </div>
            <div className="text-[10px] text-slate-500 truncate">
              {user.department} • {user.role?.name}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hasPermission("dock_upload") && (
            <Link
              href="/dock-upload"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white"
            >
              <Camera className="h-3.5 w-3.5" />
              Scan
            </Link>
          )}
          <Button variant="outline" size="sm" onClick={handleLogout}>
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* Main Content or 403 Department Guard */}
      <main className="flex-1 lg:pl-64 pb-20 lg:pb-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6">
          {routeAuthorized ? (
            children
          ) : (
            <Card className="max-w-lg mx-auto mt-12 border-rose-200 bg-rose-50/50">
              <CardContent className="p-8 text-center space-y-4">
                <div className="h-12 w-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-rose-900">Department Access Restricted (403)</h2>
                  <p className="text-sm text-rose-700 mt-1">
                    Your account (<strong>{user.department}</strong> — <span className="font-mono">{user.role?.name}</span>) does not have privilege to access <strong>{currentRouteMeta?.label}</strong>.
                  </p>
                </div>
                <div className="flex justify-center gap-2">
                  <Button onClick={() => router.push(getHomeRoute(user))}>
                    Go to My Department Workspace
                  </Button>
                  <Button variant="outline" onClick={handleLogout}>
                    Switch Account
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </main>

      {/* Mobile / Tablet Bottom Navigation (Filtered by Role) */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white flex justify-around py-1.5 px-1"
      >
        {allowedNav.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 py-1 px-2 rounded-lg text-[11px] font-medium",
                active ? "text-blue-600 bg-blue-50/70" : "text-slate-500"
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
