"use client";

import React from "react";
import { Globe } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { Locale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const OPTIONS: Array<{ code: Locale; label: string }> = [
  { code: "en", label: "EN" },
  { code: "fr", label: "FR" },
  { code: "ar", label: "عربي" },
];

export function LanguageSwitcher({
  dark = false,
  className,
}: {
  dark?: boolean;
  className?: string;
}) {
  const { locale, setLocale } = useLanguage();

  return (
    <div
      className={cn(
        "inline-flex items-center rounded-xl border p-1 text-xs",
        dark
          ? "border-white/15 bg-white/10 text-white"
          : "border-slate-200 bg-slate-100 text-slate-700",
        className
      )}
      role="group"
      aria-label="Language selector"
    >
      <Globe className={cn("h-3.5 w-3.5 mx-1.5 shrink-0", dark ? "text-white/70" : "text-slate-400")} />
      {OPTIONS.map((opt) => {
        const active = locale === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            onClick={() => setLocale(opt.code)}
            className={cn(
              "px-2 py-1 rounded-lg font-semibold transition-all",
              active
                ? "bg-white text-slate-900 shadow-sm"
                : dark
                ? "text-white/75 hover:text-white hover:bg-white/10"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
