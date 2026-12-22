"use client";

import React from "react";
import { Palette } from "lucide-react";
import { THEMES, ThemeId, useTheme } from "@/context/ThemeContext";
import { cn } from "@/lib/utils";

export function ThemeSwitcher({
  dark = false,
  className,
}: {
  dark?: boolean;
  className?: string;
}) {
  const { theme, setTheme } = useTheme();
  const options: ThemeId[] = ["peach-skyline", "california-beaches"];

  return (
    <div
      className={cn(
        "inline-flex items-center gap-1 rounded-xl p-1 text-[11px]",
        dark
          ? "bg-white/10 border border-white/15 text-white"
          : "bg-slate-100 border border-slate-200 text-slate-700",
        className
      )}
      role="group"
      aria-label="Color palette selector"
    >
      <Palette className={cn("h-3.5 w-3.5 mx-1 shrink-0", dark ? "text-white/70" : "text-slate-400")} />
      {options.map((id) => {
        const meta = THEMES[id];
        const active = theme === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => setTheme(id)}
            title={meta.name}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold transition-all",
              active
                ? dark
                  ? "bg-white text-slate-900 shadow-sm"
                  : "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200"
                : dark
                ? "text-white/75 hover:text-white hover:bg-white/10"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <span className="flex -space-x-1 rtl:space-x-reverse">
              {meta.swatches.slice(0, 3).map((hex) => (
                <span
                  key={hex}
                  className="h-2.5 w-2.5 rounded-full border border-black/15"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </span>
            <span>{meta.shortName}</span>
          </button>
        );
      })}
    </div>
  );
}
