"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Crown,
  FlaskConical,
  Loader2,
  Lock,
  Receipt,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui/primitives";

const DEMO_ACCOUNTS = [
  {
    label: "Admin (Full Control)",
    name: "Nadia Mansour",
    email: "admin@erp-holistic.io",
    pass: "admin123",
    role: "ADMIN",
    access: "All modules + Rules Engine + Audit Trail + Users/Roles",
    icon: ShieldCheck,
    color: "text-brand bg-brand-soft border-brand-border",
  },
  {
    label: "Chef de Département (See All)",
    name: "Youssef El Amrani",
    email: "chef@erp-holistic.io",
    pass: "chef123",
    role: "DEPARTMENT_HEAD",
    access: "Executive Dashboard + Procurement + Quality + Finance + Audit Trail",
    icon: Crown,
    color: "text-brand-accent-text bg-brand-accent-soft border-[#FDE047]",
  },
  {
    label: "Procurement & Dock",
    name: "Karim Benali",
    email: "dock@erp-holistic.io",
    pass: "dock123",
    role: "PROCUREMENT",
    access: "Purchase Orders + Dock Scan & OCR Review (Delivery Notes & Customs)",
    icon: Truck,
    color: "text-teal-700 bg-teal-50 border-teal-200",
  },
  {
    label: "Quality Control & Lab",
    name: "Dr. Claire Moreau",
    email: "qa@erp-holistic.io",
    pass: "qa123",
    role: "QUALITY_LAB",
    access: "COA Lab Scan & Review + FEFO Inventory & Blocking Zone Disposition",
    icon: FlaskConical,
    color: "text-rose-700 bg-rose-50 border-rose-200",
  },
  {
    label: "Finance & Accounts Payable",
    name: "Thomas Weber",
    email: "finance@erp-holistic.io",
    pass: "finance123",
    role: "FINANCE",
    access: "Invoice Scan & Upload + Invoice HITL Review + 3-Way Match & Payment Queue",
    icon: Receipt,
    color: "text-amber-700 bg-amber-50 border-amber-200",
  },
];

export default function LoginPage() {
  const router = useRouter();
  const { login, getHomeRoute } = useAuth();
  const { t } = useLanguage();
  const [email, setEmail] = useState("admin@erp-holistic.io");
  const [password, setPassword] = useState("admin123");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const performLogin = async (eStr: string, pStr: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const loggedUser = await login(eStr, pStr);
      router.replace(getHomeRoute(loggedUser));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin(email, password);
  };

  return (
    <div className="min-h-screen bg-[#F4F7FC] flex flex-col items-center justify-center p-4 sm:p-8 gap-4">
      <div className="w-full max-w-5xl flex justify-end">
        <LanguageSwitcher />
      </div>

      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: STOCKI Royal Solar Brand Logo + Credential Sign-in */}
        <Card className="lg:col-span-5 shadow-lg overflow-hidden border-brand-border">
          {/* Full-Bleed STOCKI Royal Cobalt + Solar Yellow Logo Hero (Option E) */}
          <div className="relative bg-[#1B56C6] overflow-hidden">
            <img
              src="/stocki-hybrid.svg"
              alt="STOCKI / ستوكي Smart ERP Logo"
              className="w-full h-44 sm:h-48 object-cover object-center"
            />
            <div className="h-1.5 w-full bg-[#FFCA18]" />
          </div>

          <CardHeader className="space-y-1 pb-3 pt-5">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-lg font-extrabold tracking-tight text-brand">
                {t("appName")}
              </CardTitle>
              <Badge variant="solar">SMART ERP</Badge>
            </div>
            <CardDescription>{t("loginSubtitle")}</CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {t("corporateEmail")}
                </label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {t("password")}
                </label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              {error && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                  {error}
                </div>
              )}

              <Button type="submit" size="lg" className="w-full" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-brand-accent" />{" "}
                    {t("authenticating")}
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4 text-brand-accent" /> {t("signInBtn")}
                  </>
                )}
              </Button>
            </form>

            <div className="mt-5 pt-4 border-t border-[#E5EEFD] text-xs text-slate-500">
              {t("auditFootnote")}
            </div>
          </CardContent>
        </Card>

        {/* Right: Quick One-Click Department Switcher */}
        <Card className="lg:col-span-7 shadow-md border-brand-border">
          <div className="h-1.5 w-full bg-gradient-to-r from-[#1B56C6] via-[#FFCA18] to-[#1B56C6]" />
          <CardHeader>
            <CardTitle>{t("quickAccessTitle")}</CardTitle>
            <CardDescription>{t("quickAccessDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {DEMO_ACCOUNTS.map((acc) => {
              const Icon = acc.icon;
              return (
                <button
                  key={acc.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pass);
                    performLogin(acc.email, acc.pass);
                  }}
                  className="w-full flex items-start gap-3.5 rounded-xl border border-[#DCE7FB] bg-white p-3.5 text-left transition-all hover:border-brand hover:bg-brand-soft/60 disabled:opacity-60"
                >
                  <div
                    className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 ${acc.color}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900">{acc.label}</span>
                      <Badge
                        variant={
                          acc.role === "ADMIN"
                            ? "info"
                            : acc.role === "DEPARTMENT_HEAD"
                            ? "solar"
                            : "neutral"
                        }
                      >
                        {acc.role}
                      </Badge>
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">{acc.access}</div>
                    <div className="text-[11px] font-mono text-slate-400 mt-1">
                      {acc.name} · {acc.email} / {acc.pass}
                    </div>
                  </div>
                </button>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
