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

export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale } = useLanguage();

  return (
    <div
      className={cn(
        "inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs",
        className
      )}
      role="group"
      aria-label="Language selector"
    >
      <Globe className="h-3.5 w-3.5 text-slate-400 mx-1.5 shrink-0" />
      {OPTIONS.map((opt) => {
        const active = locale === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            onClick={() => setLocale(opt.code)}
            className={cn(
              "px-2 py-1 rounded-md font-semibold transition-all",
              active
                ? "bg-white text-[#0F2942] shadow-sm"
                : "text-slate-600 hover:text-[#0F2942]"
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
