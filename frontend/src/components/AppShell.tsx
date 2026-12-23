"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BrainCircuit,
  Camera,
  ClipboardCheck,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  Package,
  Receipt,
  ShieldAlert,
  Sliders,
  TableProperties,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { NavBadgeCounts } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { MriglaLogo } from "@/components/MriglaLogo";
import { Badge, Button, Card, CardContent } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/dashboard", labelKey: "nav_dashboard", shortKey: "nav_dashboard_short", icon: LayoutDashboard, perm: "dashboard" },
  { href: "/ai-insights", labelKey: "nav_ai", shortKey: "nav_ai_short", icon: BrainCircuit, perm: "ai_insights" },
  { href: "/dock-upload", labelKey: "nav_scan", shortKey: "nav_scan_short", icon: Camera, perm: "dock_upload" },
  { href: "/ocr-review", labelKey: "nav_review", shortKey: "nav_review_short", icon: ClipboardCheck, perm: "ocr_review" },
  { href: "/inventory", labelKey: "nav_inventory", shortKey: "nav_inventory_short", icon: Package, perm: "inventory" },
  { href: "/procurement", labelKey: "nav_procurement", shortKey: "nav_procurement_short", icon: FileSpreadsheet, perm: "procurement" },
  { href: "/finance", labelKey: "nav_finance", shortKey: "nav_finance_short", icon: Receipt, perm: "finance" },
  { href: "/audit", labelKey: "nav_audit", shortKey: "nav_audit_short", icon: History, perm: "audit_view" },
  { href: "/rules", labelKey: "nav_rules", shortKey: "nav_rules_short", icon: Sliders, perm: "rules_manage" },
  { href: "/schema", labelKey: "nav_schema", shortKey: "nav_schema_short", icon: TableProperties, perm: "schema_manage" },
  { href: "/users", labelKey: "nav_users", shortKey: "nav_users_short", icon: Users, perm: "users_manage" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout, hasPermission, getHomeRoute } = useAuth();
  const { t } = useLanguage();
  const [badges, setBadges] = useState<NavBadgeCounts>({
    ocr_needs_review: 0,
    blocked_batches: 0,
    low_stock_items: 0,
    invoices_pending: 0,
  });
  const [offline, setOffline] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isLoginPage = pathname === "/login";

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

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
        {t("authenticating")}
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
      {/* Desktop Sidebar (RTL-safe logical positioning: start-0, border-e) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 lg:start-0 border-e border-slate-200 bg-white z-30">
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-200">
          <MriglaLogo size={40} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-[#0F2942] text-sm tracking-tight leading-tight truncate">
                {t("appName").replace(/\s*ERP$/i, "")}
              </span>
              <span className="inline-flex items-center rounded-full bg-[#059669] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                ERP
              </span>
            </div>
            <div className="text-[11px] font-medium text-slate-500 truncate mt-0.5">{t("appSubtitle")}</div>
          </div>
        </div>

        {/* Language Switcher EN / FR / AR */}
        <div className="px-4 pt-3 pb-1 flex justify-center">
          <LanguageSwitcher className="w-full justify-between" />
        </div>

        <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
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
                  "flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-[#0F2942] text-white shadow-sm"
                    : "text-slate-600 hover:bg-[#EEF3F8] hover:text-[#0F2942]"
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className={cn("h-4 w-4 shrink-0", active ? "text-[#10B981]" : "text-slate-400")} />
                  <span className="truncate">{t(item.labelKey)}</span>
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
            {t("offlineBanner")}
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
            <LogOut className="h-3.5 w-3.5" /> {t("switchDept")}
          </Button>
        </div>
      </aside>

      {/* Mobile / Tablet Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/95 backdrop-blur px-3 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#0F2942] hover:bg-[#EEF3F8] shrink-0"
          >
            <Menu className="h-5 w-5" />
          </button>
          <MriglaLogo size={32} />
          <div className="min-w-0">
            <div className="font-bold text-[#0F2942] text-xs leading-none truncate">
              {user.full_name}
            </div>
            <div className="text-[10px] text-slate-500 truncate">
              {user.role?.name}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <LanguageSwitcher />
          {hasPermission("dock_upload") && (
            <Link
              href="/dock-upload"
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F2942] px-2.5 py-1.5 text-xs font-semibold text-white"
            >
              <Camera className="h-3.5 w-3.5 text-[#10B981]" />
              <span className="hidden sm:inline">{t("quickScan")}</span>
            </Link>
          )}
          <Button variant="outline" size="sm" onClick={handleLogout}>
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* Mobile / Tablet Slide-Over Navigation Drawer (< 1024px) */}
      {drawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[#0F2942]/45 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl border-e border-slate-200 h-full">
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200">
              <div className="flex items-center gap-2.5 min-w-0">
                <MriglaLogo size={34} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-[#0F2942] text-sm truncate">
                      {t("appName").replace(/\s*ERP$/i, "")}
                    </span>
                    <span className="inline-flex items-center rounded-full bg-[#059669] px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                      ERP
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">{t("appSubtitle")}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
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
                    onClick={() => setDrawerOpen(false)}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-[#0F2942] text-white shadow-sm"
                        : "text-slate-600 hover:bg-[#EEF3F8] hover:text-[#0F2942]"
                    )}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className={cn("h-4 w-4 shrink-0", active ? "text-[#10B981]" : "text-slate-400")} />
                      <span className="truncate">{t(item.labelKey)}</span>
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
                <LogOut className="h-3.5 w-3.5" /> {t("switchDept")}
              </Button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content (RTL-safe logical padding: lg:ps-64) */}
      <main className="flex-1 lg:ps-64 pb-20 lg:pb-8">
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
                  <h2 className="text-lg font-bold text-rose-900">{t("accessRestricted")}</h2>
                  <p className="text-sm text-rose-700 mt-1">
                    <strong>{user.department}</strong> (<span className="font-mono">{user.role?.name}</span>)
                  </p>
                </div>
                <div className="flex justify-center gap-2 flex-wrap">
                  <Button onClick={() => router.push(getHomeRoute(user))}>
                    {t("goToMyWorkspace")}
                  </Button>
                  <Button variant="outline" onClick={handleLogout}>
                    {t("switchAccount")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </main>

      {/* Mobile / Tablet Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white flex justify-around py-1.5 px-1">
        {allowedNav.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 py-1 px-2 rounded-lg text-[11px] font-semibold",
                active ? "text-[#0F2942] bg-[#EEF3F8]" : "text-slate-500"
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{t(item.shortKey)}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
