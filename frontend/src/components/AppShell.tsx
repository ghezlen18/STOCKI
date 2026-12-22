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
import { useLanguage } from "@/context/LanguageContext";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { MriglaLogo } from "@/components/MriglaLogo";
import { Badge, Button, Card, CardContent } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/dashboard", labelKey: "nav_dashboard", shortKey: "nav_dashboard_short", icon: LayoutDashboard, perm: "dashboard" },
  { href: "/dock-upload", labelKey: "nav_scan", shortKey: "nav_scan_short", icon: Camera, perm: "dock_upload" },
  { href: "/ocr-review", labelKey: "nav_review", shortKey: "nav_review_short", icon: ClipboardCheck, perm: "ocr_review" },
  { href: "/inventory", labelKey: "nav_inventory", shortKey: "nav_inventory_short", icon: Package, perm: "inventory" },
  { href: "/procurement", labelKey: "nav_procurement", shortKey: "nav_procurement_short", icon: FileSpreadsheet, perm: "procurement" },
  { href: "/finance", labelKey: "nav_finance", shortKey: "nav_finance_short", icon: Receipt, perm: "finance" },
  { href: "/audit", labelKey: "nav_audit", shortKey: "nav_audit_short", icon: History, perm: "audit_view" },
  { href: "/rules", labelKey: "nav_rules", shortKey: "nav_rules_short", icon: Sliders, perm: "rules_manage" },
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

  const isLoginPage = pathname === "/login";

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
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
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
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Desktop Sidebar — Styled with Active Palette Anchor (Peach Skyline / California Beaches) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 lg:start-0 mrigla-sidebar text-white z-30 shadow-lg">
        {/* Top Palette Accent Ribbon */}
        <div className="h-1.5 w-full mrigla-gradient-bar shrink-0" />

        <div className="flex items-center gap-3 px-5 py-4 border-b border-white/10">
          <MriglaLogo size={40} className="ring-1 ring-white/20" />
          <div className="min-w-0">
            <div className="font-extrabold text-white text-sm tracking-wide leading-tight truncate">
              {t("appName")}
            </div>
            <div className="text-[11px] font-medium text-white/70 truncate">
              {t("appSubtitle")}
            </div>
          </div>
        </div>

        {/* Palette & Language Switchers */}
        <div className="px-3.5 pt-3 pb-1 space-y-2">
          <ThemeSwitcher dark className="w-full justify-between" />
          <LanguageSwitcher dark className="w-full justify-between" />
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
                style={
                  active
                    ? { backgroundColor: "var(--brand-sky)", color: "#0f172a" }
                    : undefined
                }
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all",
                  active
                    ? "shadow-sm"
                    : "text-white/80 hover:bg-white/10 hover:text-white"
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className={cn("h-4 w-4 shrink-0", active ? "text-slate-900" : "text-white/70")} />
                  <span className="truncate">{t(item.labelKey)}</span>
                </span>
                {badgeCount > 0 && (
                  <span
                    style={
                      badgeDanger
                        ? undefined
                        : {
                            backgroundColor: "var(--brand-warm)",
                            color: "var(--brand-warm-text)",
                          }
                    }
                    className={cn(
                      "inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold",
                      badgeDanger ? "bg-rose-500 text-white" : ""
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
          <div
            style={{ backgroundColor: "var(--brand-warm)", color: "var(--brand-warm-text)" }}
            className="mx-3 mb-2 rounded-xl px-3 py-2 text-[11px] font-semibold flex items-center gap-2"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            {t("offlineBanner")}
          </div>
        )}

        {/* Signed-in Department Identity & Switcher */}
        <div className="p-3.5 border-t border-white/10 space-y-2.5 bg-black/10">
          <div className="rounded-xl bg-white/10 border border-white/15 p-3">
            <div className="text-xs font-bold text-white truncate">{user.full_name}</div>
            <div className="text-[11px] text-white/70 truncate">{user.department}</div>
            <div className="mt-1.5">
              <span
                style={{
                  backgroundColor: "var(--brand-mint)",
                  color: "#0f172a",
                }}
                className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wide"
              >
                {user.role?.name || "USER"}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold py-2 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" /> {t("switchDept")}
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 border-b border-[var(--brand-card-border)] bg-white/95 backdrop-blur">
        <div className="h-1 w-full mrigla-gradient-bar" />
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <MriglaLogo size={32} />
            <div className="min-w-0">
              <div className="font-bold text-slate-900 text-xs leading-none truncate">
                {user.full_name}
              </div>
              <div className="text-[10px] text-slate-500 truncate">{user.role?.name}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
            <ThemeSwitcher />
            <LanguageSwitcher />
            {hasPermission("dock_upload") && (
              <Link
                href="/dock-upload"
                className="inline-flex items-center gap-1 rounded-lg mrigla-btn-primary px-2.5 py-1.5 text-xs font-semibold"
              >
                <Camera className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("quickScan")}</span>
              </Link>
            )}
            <Button variant="outline" size="sm" onClick={handleLogout}>
              <LogOut className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 lg:ps-64 pb-20 lg:pb-8">
        <div className="hidden lg:block h-1.5 w-full mrigla-gradient-bar" />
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
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--brand-card-border)] bg-white flex justify-around py-1.5 px-1">
        {allowedNav.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              style={active ? { backgroundColor: "var(--brand-sky-soft)", color: "var(--brand-primary)" } : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 py-1 px-2.5 rounded-xl text-[11px] font-semibold",
                active ? "" : "text-slate-500"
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
