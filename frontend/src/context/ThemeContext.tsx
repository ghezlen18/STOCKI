"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type ThemeId = "peach-skyline" | "california-beaches";

export const THEMES: Record<
  ThemeId,
  {
    id: ThemeId;
    name: string;
    shortName: string;
    swatches: [string, string, string, string];
  }
> = {
  "peach-skyline": {
    id: "peach-skyline",
    name: "Peach Skyline",
    shortName: "Peach",
    swatches: ["#FFDBBB", "#BADDFF", "#BAFFF5", "#496580"],
  },
  "california-beaches": {
    id: "california-beaches",
    name: "California Beaches",
    shortName: "California",
    swatches: ["#FFC067", "#66F4FF", "#66C4FF", "#7D99AA"],
  },
};

const THEME_KEY = "mrigla_erp_theme";

interface ThemeContextValue {
  theme: ThemeId;
  setTheme: (t: ThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>("peach-skyline");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = localStorage.getItem(THEME_KEY) as ThemeId | null;
    if (saved === "peach-skyline" || saved === "california-beaches") {
      setThemeState(saved);
    }
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const setTheme = useCallback((t: ThemeId) => {
    setThemeState(t);
    if (typeof window !== "undefined") {
      localStorage.setItem(THEME_KEY, t);
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
